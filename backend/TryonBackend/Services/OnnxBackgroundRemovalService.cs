using Microsoft.ML.OnnxRuntime;
using Microsoft.ML.OnnxRuntime.Tensors;
using SkiaSharp;

namespace TryonBackend.Services;

/// <summary>
/// High-precision commercial (MIT-licensed) BEN2 Confidence-Guided Matting pipeline
/// paired with aspect-preserving multi-scale ROI refinement, He et al. guided edge matting,
/// and matte color unmixing tailored for delicate gold/diamond/gemstone jewellery.
/// </summary>
public sealed class OnnxBackgroundRemovalService : IBackgroundRemovalService, IDisposable
{
    private const int ModelSize = 1024;
    private const string ModelFileName = "BEN2_Base.onnx";
    private const string ModelDownloadUrl =
        "https://huggingface.co/PramaLLC/BEN2/resolve/main/BEN2_Base.onnx";

    private static readonly float[] ImageNetMean = [0.485f, 0.456f, 0.406f];
    private static readonly float[] ImageNetStd = [0.229f, 0.224f, 0.225f];

    private readonly string _modelPath;
    private readonly ILogger<OnnxBackgroundRemovalService> _logger;
    private readonly SemaphoreSlim _initLock = new(1, 1);
    private readonly SemaphoreSlim _inferenceLock = new(1, 1);
    private InferenceSession? _session;

    public OnnxBackgroundRemovalService(
        IWebHostEnvironment env,
        ILogger<OnnxBackgroundRemovalService> logger)
    {
        _modelPath = Path.Combine(env.ContentRootPath, "App_Data", ModelFileName);
        _logger = logger;
    }

    public async Task<byte[]> RemoveBackgroundToPngAsync(
        Stream imageStream,
        CancellationToken cancellationToken = default)
    {
        var session = await GetOrCreateSessionAsync(cancellationToken);

        await using var buffer = new MemoryStream();
        await imageStream.CopyToAsync(buffer, cancellationToken);
        var inputBytes = buffer.ToArray();

        // STEP 1: Decode preserving original resolution & EXIF orientation (unpremultiplied RGBA)
        using var original = DecodeAndOrientBitmap(inputBytes);
        int origW = original.Width;
        int origH = original.Height;

        // Preserve any pre-existing alpha channel if an already partially masked PNG is uploaded
        byte[]? origAlpha = CapturePreexistingAlphaIfAny(original, origW * origH);

        // STEP 2: Aspect-preserving BEN2 segmentation + adaptive high-res ROI zoom pass
        float[] alpha = await RunMultiScaleSegmentationAsync(
            session,
            original,
            origW,
            origH,
            cancellationToken);

        // STEP 3-5: Guided edge matting, matte color unmixing, RGBA PNG encode, and validation
        return FinalizeAndEncodePng(original, alpha, origAlpha, origW, origH);
    }

    private static byte[]? CapturePreexistingAlphaIfAny(SKBitmap original, int pixelCount)
    {
        var span = original.GetPixelSpan();
        return HasMeaningfulTransparency(span) ? ExtractAlphaChannel(span, pixelCount) : null;
    }

    private static byte[] FinalizeAndEncodePng(
        SKBitmap original,
        float[] alpha,
        byte[]? origAlpha,
        int origW,
        int origH)
    {
        var rgba = original.GetPixelSpan();

        // STEP 3: Edge-aware Guided Image Matting & non-destructive detail preservation
        RefineAlphaWithGuidedMatting(rgba, alpha, origW, origH);

        // STEP 4: Matte color unmixing (I = alpha*F + (1-alpha)*B) to strip edge halos without blurring
        UnmixEdgeColorsAndApplyAlpha(rgba, alpha, origAlpha, origW, origH);

        // STEP 5: Encode lossless full-resolution transparent RGBA PNG
        using var skImage = SKImage.FromBitmap(original);
        using var encoded = skImage.Encode(SKEncodedImageFormat.Png, 100)
            ?? throw new InvalidOperationException("Failed to encode transparent PNG output.");
        byte[] pngBytes = encoded.ToArray();

        // Validate output quality & resolution integrity before persisting to disk/SQL
        ValidateProcessedOutput(rgba, pngBytes, origW, origH);

        return pngBytes;
    }

    private async Task<InferenceSession> GetOrCreateSessionAsync(CancellationToken cancellationToken)
    {
        if (_session != null)
        {
            return _session;
        }

        await _initLock.WaitAsync(cancellationToken);
        try
        {
            if (_session != null)
            {
                return _session;
            }

            if (!File.Exists(_modelPath))
            {
                Directory.CreateDirectory(Path.GetDirectoryName(_modelPath)!);
                _logger.LogInformation("Downloading BEN2_Base MIT ONNX model to {Path}", _modelPath);
                using var http = new HttpClient { Timeout = TimeSpan.FromMinutes(10) };
                await using var remoteStream = await http.GetStreamAsync(ModelDownloadUrl, cancellationToken);
                await using var fileStream = File.Create(_modelPath);
                await remoteStream.CopyToAsync(fileStream, cancellationToken);
            }

            var options = new Microsoft.ML.OnnxRuntime.SessionOptions
            {
                GraphOptimizationLevel = GraphOptimizationLevel.ORT_ENABLE_ALL,
                EnableCpuMemArena = false,
                EnableMemoryPattern = false,
                IntraOpNumThreads = Math.Max(2, Environment.ProcessorCount)
            };
            _session = new InferenceSession(_modelPath, options);
            return _session;
        }
        finally
        {
            _initLock.Release();
        }
    }

    private async Task<float[]> RunMultiScaleSegmentationAsync(
        InferenceSession session,
        SKBitmap original,
        int origW,
        int origH,
        CancellationToken cancellationToken)
    {
        // Pass 1: Full-frame aspect-preserving letterbox segmentation
        float[] globalAlpha = await RunSinglePassAsync(session, original, cancellationToken);

        // If the jewellery occupies a small region inside a high-res photo, zoom onto the subject
        // for a second 1024x1024 pass to preserve sub-millimeter chain links, hooks, and stones.
        if (Math.Max(origW, origH) > ModelSize &&
            TryComputeExpandedForegroundRoi(globalAlpha, origW, origH, out var roi) &&
            roi.Width < origW * 0.62f &&
            roi.Height < origH * 0.62f &&
            roi.Width >= 96 &&
            roi.Height >= 96)
        {
            using var cropBmp = new SKBitmap(
                new SKImageInfo(roi.Width, roi.Height, SKColorType.Rgba8888, SKAlphaType.Unpremul));
            using (var canvas = new SKCanvas(cropBmp))
            using (var srcImg = SKImage.FromBitmap(original))
            {
                canvas.DrawImage(
                    srcImg,
                    new SKRect(roi.Left, roi.Top, roi.Right, roi.Bottom),
                    new SKRect(0, 0, roi.Width, roi.Height),
                    new SKSamplingOptions(SKFilterMode.Linear, SKMipmapMode.None));
            }

            float[] roiAlpha = await RunSinglePassAsync(session, cropBmp, cancellationToken);
            MergeRoiAlpha(globalAlpha, roiAlpha, origW, roi);
        }

        return globalAlpha;
    }

    private async Task<float[]> RunSinglePassAsync(
        InferenceSession session,
        SKBitmap source,
        CancellationToken cancellationToken)
    {
        int srcW = source.Width;
        int srcH = source.Height;

        // Symmetric clamp-edge square letterbox preserves aspect ratio without introducing hard borders
        using var letterbox = CreateClampLetterboxBitmap(source, ModelSize, out float padLeft, out float padTop, out float contentW, out float contentH);
        var inputTensor = BuildNormalizedTensor(letterbox);
        string inputName = session.InputMetadata.Keys.First();

        float[] modelMask = new float[ModelSize * ModelSize];

        await _inferenceLock.WaitAsync(cancellationToken);
        try
        {
            cancellationToken.ThrowIfCancellationRequested();
            using var results = session.Run([NamedOnnxValue.CreateFromTensor(inputName, inputTensor)]);
            ExtractProbabilityGrid(results.Last(), modelMask);
        }
        finally
        {
            _inferenceLock.Release();
        }

        return ResampleRegionBilinear(modelMask, ModelSize, ModelSize, padLeft, padTop, contentW, contentH, srcW, srcH);
    }

    private static SKBitmap CreateClampLetterboxBitmap(
        SKBitmap source,
        int targetSize,
        out float padLeft,
        out float padTop,
        out float contentW,
        out float contentH)
    {
        int srcW = source.Width;
        int srcH = source.Height;
        float scale = Math.Min((float)targetSize / srcW, (float)targetSize / srcH);
        contentW = srcW * scale;
        contentH = srcH * scale;
        padLeft = (targetSize - contentW) * 0.5f;
        padTop = (targetSize - contentH) * 0.5f;

        var dst = new SKBitmap(new SKImageInfo(targetSize, targetSize, SKColorType.Rgba8888, SKAlphaType.Unpremul));
        using var canvas = new SKCanvas(dst);
        using var srcImg = SKImage.FromBitmap(source);

        // Edge-clamped background fill prevents artificial box seams inside Swin attention windows
        var sampling = new SKSamplingOptions(SKFilterMode.Linear, SKMipmapMode.Linear);
        var matrix = SKMatrix.CreateScaleTranslation(scale, scale, padLeft, padTop);
        using var paint = new SKPaint
        {
            Shader = srcImg.ToShader(SKShaderTileMode.Clamp, SKShaderTileMode.Clamp, sampling, matrix)
        };
        canvas.DrawRect(0, 0, targetSize, targetSize, paint);

        return dst;
    }

    private static DenseTensor<float> BuildNormalizedTensor(SKBitmap image)
    {
        var tensor = new DenseTensor<float>([1, 3, ModelSize, ModelSize]);
        var bytes = image.GetPixelSpan();

        for (int y = 0; y < ModelSize; y++)
        {
            int rowOffset = y * ModelSize * 4;
            for (int x = 0; x < ModelSize; x++)
            {
                int idx = rowOffset + x * 4;
                tensor[0, 0, y, x] = (bytes[idx] / 255f - ImageNetMean[0]) / ImageNetStd[0];
                tensor[0, 1, y, x] = (bytes[idx + 1] / 255f - ImageNetMean[1]) / ImageNetStd[1];
                tensor[0, 2, y, x] = (bytes[idx + 2] / 255f - ImageNetMean[2]) / ImageNetStd[2];
            }
        }

        return tensor;
    }

    private static void ExtractProbabilityGrid(DisposableNamedOnnxValue outputValue, float[] dest)
    {
        float min = float.MaxValue;
        float max = float.MinValue;

        if (outputValue.ElementType == TensorElementType.Float16)
        {
            var t16 = outputValue.AsTensor<Float16>();
            for (int y = 0; y < ModelSize; y++)
            {
                int row = y * ModelSize;
                for (int x = 0; x < ModelSize; x++)
                {
                    float v = (float)t16[0, 0, y, x];
                    dest[row + x] = v;
                    if (v < min) min = v;
                    if (v > max) max = v;
                }
            }
        }
        else
        {
            var t32 = outputValue.AsTensor<float>();
            for (int y = 0; y < ModelSize; y++)
            {
                int row = y * ModelSize;
                for (int x = 0; x < ModelSize; x++)
                {
                    float v = t32[0, 0, y, x];
                    dest[row + x] = v;
                    if (v < min) min = v;
                    if (v > max) max = v;
                }
            }
        }

        bool isLogits = min < -0.02f || max > 1.02f;
        for (int i = 0; i < dest.Length; i++)
        {
            float raw = dest[i];
            dest[i] = isLogits
                ? 1f / (1f + MathF.Exp(-Math.Clamp(raw, -20f, 20f)))
                : Math.Clamp(raw, 0f, 1f);
        }
    }

    private static float[] ResampleRegionBilinear(
        float[] src,
        int srcW,
        int srcH,
        float regionX,
        float regionY,
        float regionW,
        float regionH,
        int dstW,
        int dstH)
    {
        var dst = new float[dstW * dstH];
        float scaleX = regionW / dstW;
        float scaleY = regionH / dstH;

        for (int y = 0; y < dstH; y++)
        {
            float sy = Math.Clamp(regionY + (y + 0.5f) * scaleY - 0.5f, 0f, srcH - 1f);
            int y0 = (int)MathF.Floor(sy);
            int y1 = Math.Min(srcH - 1, y0 + 1);
            float fy = sy - y0;

            int dstRow = y * dstW;
            int row0 = y0 * srcW;
            int row1 = y1 * srcW;

            for (int x = 0; x < dstW; x++)
            {
                float sx = Math.Clamp(regionX + (x + 0.5f) * scaleX - 0.5f, 0f, srcW - 1f);
                int x0 = (int)MathF.Floor(sx);
                int x1 = Math.Min(srcW - 1, x0 + 1);
                float fx = sx - x0;

                float top = src[row0 + x0] * (1f - fx) + src[row0 + x1] * fx;
                float bot = src[row1 + x0] * (1f - fx) + src[row1 + x1] * fx;
                dst[dstRow + x] = Math.Clamp(top * (1f - fy) + bot * fy, 0f, 1f);
            }
        }

        return dst;
    }

    private static bool TryComputeExpandedForegroundRoi(
        float[] alpha,
        int w,
        int h,
        out SKRectI roi)
    {
        int minX = w, maxX = -1, minY = h, maxY = -1;
        for (int y = 0; y < h; y++)
        {
            int row = y * w;
            for (int x = 0; x < w; x++)
            {
                if (alpha[row + x] > 0.12f)
                {
                    if (x < minX) minX = x;
                    if (x > maxX) maxX = x;
                    if (y < minY) minY = y;
                    if (y > maxY) maxY = y;
                }
            }
        }

        if (maxX <= minX || maxY <= minY)
        {
            roi = default;
            return false;
        }

        int bw = maxX - minX + 1;
        int bh = maxY - minY + 1;
        int pad = Math.Max(24, (int)(Math.Max(bw, bh) * 0.14f));
        int left = Math.Max(0, minX - pad);
        int top = Math.Max(0, minY - pad);
        int right = Math.Min(w, maxX + 1 + pad);
        int bottom = Math.Min(h, maxY + 1 + pad);

        roi = new SKRectI(left, top, right, bottom);
        return true;
    }

    private static void MergeRoiAlpha(float[] globalAlpha, float[] roiAlpha, int fullW, SKRectI roi)
    {
        int rw = roi.Width;
        int rh = roi.Height;
        int feather = Math.Max(12, Math.Min(rw, rh) / 16);

        for (int ry = 0; ry < rh; ry++)
        {
            float wy = 1f;
            if (ry < feather) wy = Math.Min(wy, (float)ry / feather);
            if (rh - 1 - ry < feather) wy = Math.Min(wy, (float)(rh - 1 - ry) / feather);

            int fy = roi.Top + ry;
            int gRow = fy * fullW;
            int rRow = ry * rw;

            for (int rx = 0; rx < rw; rx++)
            {
                float wx = wy;
                if (rx < feather) wx = Math.Min(wx, (float)rx / feather);
                if (rw - 1 - rx < feather) wx = Math.Min(wx, (float)(rw - 1 - rx) / feather);

                int gi = gRow + roi.Left + rx;
                float gVal = globalAlpha[gi];
                float rVal = roiAlpha[rRow + rx];
                // Preserve high-detail chains recovered by zoomed ROI pass without erasing global detections
                float blended = gVal * (1f - wx) + Math.Max(rVal, gVal * 0.85f) * wx;
                globalAlpha[gi] = Math.Clamp(blended, 0f, 1f);
            }
        }
    }

    /// <summary>
    /// Refines uncertain jewellery boundaries using edge-aware Fast Guided Filter
    /// while recovering tiny internal specular highlight pinholes on stones/metal.
    /// Never aggressively erodes or removes exterior thin chains.
    /// </summary>
    private static void RefineAlphaWithGuidedMatting(
        ReadOnlySpan<byte> rgba,
        float[] alpha,
        int w,
        int h)
    {
        int n = w * h;

        // 1. Estimate global perimeter background color for non-background specular discrimination
        EstimateBorderBackgroundColor(rgba, w, h, out float bgR, out float bgG, out float bgB);

        // 2. Recover isolated 1-2px specular diamond/metal pinholes inside dense jewellery bodies
        // without filling open chain links or ring holes that match the background color.
        var snapshot = (float[])alpha.Clone();
        for (int y = 1; y < h - 1; y++)
        {
            int row = y * w;
            for (int x = 1; x < w - 1; x++)
            {
                int idx = row + x;
                float a = snapshot[idx];
                if (a >= 0.82f) continue;

                int highCount = 0;
                float sumHigh = 0f;
                for (int dy = -1; dy <= 1; dy++)
                {
                    int nRow = (y + dy) * w;
                    for (int dx = -1; dx <= 1; dx++)
                    {
                        if (dx == 0 && dy == 0) continue;
                        float na = snapshot[nRow + x + dx];
                        if (na >= 0.90f)
                        {
                            highCount++;
                            sumHigh += na;
                        }
                    }
                }

                if (highCount >= 6)
                {
                    int px = idx * 4;
                    float dR = rgba[px] - bgR;
                    float dG = rgba[px + 1] - bgG;
                    float dB = rgba[px + 2] - bgB;
                    float bgDistSq = (dR * dR + dG * dG + dB * dB) / 3f;
                    // Only restore if this pixel does not match the background showing through an open hole
                    if (bgDistSq > 18f * 18f)
                    {
                        alpha[idx] = sumHigh / highCount;
                    }
                }
            }
        }

        // 3. O(N) Guided Image Filtering (He et al.) using perceptual luminance guidance
        var guide = new float[n];
        for (int i = 0; i < n; i++)
        {
            int px = i * 4;
            guide[i] = (0.299f * rgba[px] + 0.587f * rgba[px + 1] + 0.114f * rgba[px + 2]) / 255f;
        }

        const int radius = 2; // Compact 5x5 support keeps micro chains and beads crisp
        const float eps = 0.0015f;

        float[] meanI = BoxFilter(guide, w, h, radius);
        float[] meanP = BoxFilter(alpha, w, h, radius);

        var corrIIInput = new float[n];
        var corrIpInput = new float[n];
        for (int i = 0; i < n; i++)
        {
            corrIIInput[i] = guide[i] * guide[i];
            corrIpInput[i] = guide[i] * alpha[i];
        }

        float[] corrII = BoxFilter(corrIIInput, w, h, radius);
        float[] corrIp = BoxFilter(corrIpInput, w, h, radius);

        var coefA = new float[n];
        var coefB = new float[n];
        for (int i = 0; i < n; i++)
        {
            float varI = Math.Max(0f, corrII[i] - meanI[i] * meanI[i]);
            float covIp = corrIp[i] - meanI[i] * meanP[i];
            float a = covIp / (varI + eps);
            coefA[i] = a;
            coefB[i] = meanP[i] - a * meanI[i];
        }

        float[] meanA = BoxFilter(coefA, w, h, radius);
        float[] meanB = BoxFilter(coefB, w, h, radius);

        // Apply guided refinement exclusively inside transition boundaries (preserve solid metal/gems & pure background)
        for (int i = 0; i < n; i++)
        {
            float raw = alpha[i];
            if (raw > 0.025f && raw < 0.96f)
            {
                float guided = Math.Clamp(meanA[i] * guide[i] + meanB[i], 0f, 1f);
                // Bias slightly toward preserving thin metallic filaments when BEN2 detected transition
                alpha[i] = Math.Clamp(0.45f * raw + 0.55f * guided, 0f, 1f);
            }

            if (alpha[i] < 0.025f) alpha[i] = 0f;
            else if (alpha[i] > 0.975f) alpha[i] = 1f;
        }
    }

    private static float[] BoxFilter(float[] src, int w, int h, int radius)
    {
        var temp = new float[w * h];
        var dst = new float[w * h];

        // Separable sliding horizontal sum
        for (int y = 0; y < h; y++)
        {
            int row = y * w;
            float sum = 0f;
            int count = 0;
            for (int x = 0; x <= Math.Min(w - 1, radius); x++)
            {
                sum += src[row + x];
                count++;
            }
            for (int x = 0; x < w; x++)
            {
                if (x > 0)
                {
                    int addX = x + radius;
                    if (addX < w) { sum += src[row + addX]; count++; }
                    int remX = x - radius - 1;
                    if (remX >= 0) { sum -= src[row + remX]; count--; }
                }
                temp[row + x] = sum / count;
            }
        }

        // Separable sliding vertical sum
        for (int x = 0; x < w; x++)
        {
            float sum = 0f;
            int count = 0;
            for (int y = 0; y <= Math.Min(h - 1, radius); y++)
            {
                sum += temp[y * w + x];
                count++;
            }
            for (int y = 0; y < h; y++)
            {
                if (y > 0)
                {
                    int addY = y + radius;
                    if (addY < h) { sum += temp[addY * w + x]; count++; }
                    int remY = y - radius - 1;
                    if (remY >= 0) { sum -= temp[remY * w + x]; count--; }
                }
                dst[y * w + x] = sum / count;
            }
        }

        return dst;
    }

    /// <summary>
    /// Strips dark/colored background fringe halos via matte color unmixing:
    ///   F = clamp((I - (1 - alpha) * B_local) / alpha)
    /// stabilized with nearest confident foreground color for ultra-faint wisps.
    /// </summary>
    private static void UnmixEdgeColorsAndApplyAlpha(
        Span<byte> rgba,
        float[] alpha,
        byte[]? origInputAlpha,
        int w,
        int h)
    {
        int total = w * h;
        byte[] origRgb = new byte[total * 3];
        for (int i = 0; i < total; i++)
        {
            int px = i * 4;
            int rgb = i * 3;
            origRgb[rgb] = rgba[px];
            origRgb[rgb + 1] = rgba[px + 1];
            origRgb[rgb + 2] = rgba[px + 2];
        }

        EstimateBorderBackgroundColor(rgba, w, h, out float globalBgR, out float globalBgG, out float globalBgB);

        for (int y = 0; y < h; y++)
        {
            int row = y * w;
            for (int x = 0; x < w; x++)
            {
                int i = row + x;
                int px = i * 4;
                float a = alpha[i];

                if (origInputAlpha != null && origInputAlpha[i] < 255)
                {
                    a *= origInputAlpha[i] / 255f;
                }

                byte outAlpha = (byte)Math.Clamp((int)MathF.Round(a * 255f), 0, 255);
                if (outAlpha == 0)
                {
                    rgba[px] = 0;
                    rgba[px + 1] = 0;
                    rgba[px + 2] = 0;
                    rgba[px + 3] = 0;
                    continue;
                }

                if (outAlpha < 246)
                {
                    float sumFgW = 0f, sumFgR = 0f, sumFgG = 0f, sumFgB = 0f;
                    float sumBgW = 0f, sumBgR = 0f, sumBgG = 0f, sumBgB = 0f;

                    int yMin = Math.Max(0, y - 5);
                    int yMax = Math.Min(h - 1, y + 5);
                    int xMin = Math.Max(0, x - 5);
                    int xMax = Math.Min(w - 1, x + 5);

                    for (int ny = yMin; ny <= yMax; ny++)
                    {
                        int dy = ny - y;
                        int nRow = ny * w;
                        for (int nx = xMin; nx <= xMax; nx++)
                        {
                            int nIdx = nRow + nx;
                            float na = alpha[nIdx];
                            int dx = nx - x;
                            float distW = 1f / (1f + dx * dx + dy * dy);
                            int nRgb = nIdx * 3;

                            if (na >= 0.92f)
                            {
                                float wFg = na * distW;
                                sumFgW += wFg;
                                sumFgR += wFg * origRgb[nRgb];
                                sumFgG += wFg * origRgb[nRgb + 1];
                                sumFgB += wFg * origRgb[nRgb + 2];
                            }
                            else if (na <= 0.03f && (origInputAlpha == null || origInputAlpha[nIdx] > 200))
                            {
                                sumBgW += distW;
                                sumBgR += distW * origRgb[nRgb];
                                sumBgG += distW * origRgb[nRgb + 1];
                                sumBgB += distW * origRgb[nRgb + 2];
                            }
                        }
                    }

                    int cRgb = i * 3;
                    float obsR = origRgb[cRgb];
                    float obsG = origRgb[cRgb + 1];
                    float obsB = origRgb[cRgb + 2];

                    float bR = sumBgW > 1e-4f ? sumBgR / sumBgW : globalBgR;
                    float bG = sumBgW > 1e-4f ? sumBgG / sumBgW : globalBgG;
                    float bB = sumBgW > 1e-4f ? sumBgB / sumBgW : globalBgB;

                    float alphaSafe = Math.Max(a, 0.24f);
                    float unmixR = Math.Clamp((obsR - (1f - a) * bR) / alphaSafe, 0f, 255f);
                    float unmixG = Math.Clamp((obsG - (1f - a) * bG) / alphaSafe, 0f, 255f);
                    float unmixB = Math.Clamp((obsB - (1f - a) * bB) / alphaSafe, 0f, 255f);

                    if (sumFgW > 1e-5f)
                    {
                        float fR = sumFgR / sumFgW;
                        float fG = sumFgG / sumFgW;
                        float fB = sumFgB / sumFgW;

                        // Smoothly mix clean color-unmixed edge with nearest confident metal/gem tone
                        float unmixWeight = Math.Clamp((a - 0.12f) / 0.55f, 0.15f, 0.85f);
                        rgba[px] = (byte)Math.Clamp((int)MathF.Round(unmixR * unmixWeight + fR * (1f - unmixWeight)), 0, 255);
                        rgba[px + 1] = (byte)Math.Clamp((int)MathF.Round(unmixG * unmixWeight + fG * (1f - unmixWeight)), 0, 255);
                        rgba[px + 2] = (byte)Math.Clamp((int)MathF.Round(unmixB * unmixWeight + fB * (1f - unmixWeight)), 0, 255);
                    }
                    else
                    {
                        rgba[px] = (byte)MathF.Round(unmixR);
                        rgba[px + 1] = (byte)MathF.Round(unmixG);
                        rgba[px + 2] = (byte)MathF.Round(unmixB);
                    }
                }

                rgba[px + 3] = outAlpha;
            }
        }
    }

    private static void EstimateBorderBackgroundColor(
        ReadOnlySpan<byte> rgba,
        int w,
        int h,
        out float bgR,
        out float bgG,
        out float bgB)
    {
        double rSum = 0, gSum = 0, bSum = 0;
        int count = 0;
        int step = Math.Max(1, Math.Min(w, h) / 64);

        for (int x = 0; x < w; x += step)
        {
            int topPx = x * 4;
            int botPx = ((h - 1) * w + x) * 4;
            if (rgba[topPx + 3] > 200)
            {
                rSum += rgba[topPx]; gSum += rgba[topPx + 1]; bSum += rgba[topPx + 2]; count++;
            }
            if (rgba[botPx + 3] > 200)
            {
                rSum += rgba[botPx]; gSum += rgba[botPx + 1]; bSum += rgba[botPx + 2]; count++;
            }
        }

        if (count == 0)
        {
            bgR = 255f; bgG = 255f; bgB = 255f;
            return;
        }

        bgR = (float)(rSum / count);
        bgG = (float)(gSum / count);
        bgB = (float)(bSum / count);
    }

    private static bool HasMeaningfulTransparency(ReadOnlySpan<byte> rgba)
    {
        for (int i = 3; i < rgba.Length; i += 16)
        {
            if (rgba[i] < 245) return true;
        }
        return false;
    }

    private static byte[] ExtractAlphaChannel(ReadOnlySpan<byte> rgba, int pixelCount)
    {
        var outArr = new byte[pixelCount];
        for (int i = 0; i < pixelCount; i++)
        {
            outArr[i] = rgba[i * 4 + 3];
        }
        return outArr;
    }

    private static SKBitmap DecodeAndOrientBitmap(byte[] bytes)
    {
        using var data = SKData.CreateCopy(bytes);
        using var codec = SKCodec.Create(data)
            ?? throw new InvalidDataException("Uploaded file could not be decoded as a valid image.");

        var info = new SKImageInfo(
            codec.Info.Width,
            codec.Info.Height,
            SKColorType.Rgba8888,
            SKAlphaType.Unpremul);

        var bitmap = new SKBitmap(info);
        var result = codec.GetPixels(info, bitmap.GetPixels());
        if (result != SKCodecResult.Success && result != SKCodecResult.IncompleteInput)
        {
            bitmap.Dispose();
            throw new InvalidDataException($"Failed to decode image pixels ({result}).");
        }

        return ApplyExifOrientation(bitmap, codec.EncodedOrigin);
    }

    private static SKBitmap ApplyExifOrientation(SKBitmap bitmap, SKEncodedOrigin origin)
    {
        if (origin == SKEncodedOrigin.TopLeft || origin == SKEncodedOrigin.Default)
        {
            return bitmap;
        }

        bool swapAxes = origin is SKEncodedOrigin.LeftTop
            or SKEncodedOrigin.RightTop
            or SKEncodedOrigin.RightBottom
            or SKEncodedOrigin.LeftBottom;

        int targetW = swapAxes ? bitmap.Height : bitmap.Width;
        int targetH = swapAxes ? bitmap.Width : bitmap.Height;

        var rotated = new SKBitmap(
            new SKImageInfo(targetW, targetH, SKColorType.Rgba8888, SKAlphaType.Unpremul));

        using (var canvas = new SKCanvas(rotated))
        {
            switch (origin)
            {
                case SKEncodedOrigin.TopRight:
                    canvas.Scale(-1, 1, targetW / 2f, targetH / 2f);
                    break;
                case SKEncodedOrigin.BottomRight:
                    canvas.RotateDegrees(180, targetW / 2f, targetH / 2f);
                    break;
                case SKEncodedOrigin.BottomLeft:
                    canvas.Scale(1, -1, targetW / 2f, targetH / 2f);
                    break;
                case SKEncodedOrigin.LeftTop:
                    canvas.Translate(targetW, 0);
                    canvas.RotateDegrees(90);
                    canvas.Scale(1, -1);
                    break;
                case SKEncodedOrigin.RightTop:
                    canvas.Translate(targetW, 0);
                    canvas.RotateDegrees(90);
                    break;
                case SKEncodedOrigin.RightBottom:
                    canvas.Translate(0, targetH);
                    canvas.RotateDegrees(270);
                    canvas.Scale(1, -1);
                    break;
                case SKEncodedOrigin.LeftBottom:
                    canvas.Translate(0, targetH);
                    canvas.RotateDegrees(270);
                    break;
            }
            using var srcImg = SKImage.FromBitmap(bitmap);
            canvas.DrawImage(srcImg, 0, 0, new SKSamplingOptions(SKCubicResampler.CatmullRom));
        }

        bitmap.Dispose();
        return rotated;
    }

    private static void ValidateProcessedOutput(
        ReadOnlySpan<byte> rgba,
        byte[] pngBytes,
        int expectedW,
        int expectedH)
    {
        if (pngBytes.Length < 64)
        {
            throw new BackgroundRemovalQualityException("Generated PNG output is empty or corrupted.");
        }

        using var verifyData = SKData.CreateCopy(pngBytes);
        using var verifyCodec = SKCodec.Create(verifyData)
            ?? throw new BackgroundRemovalQualityException("Generated PNG could not be verified as a valid image.");

        if (verifyCodec.EncodedFormat != SKEncodedImageFormat.Png ||
            verifyCodec.Info.Width != expectedW ||
            verifyCodec.Info.Height != expectedH)
        {
            throw new BackgroundRemovalQualityException(
                "Processed output failed PNG format or resolution preservation check.");
        }

        int total = expectedW * expectedH;
        int transparentCount = 0;
        int foregroundCount = 0;

        for (int i = 0; i < total; i++)
        {
            byte a = rgba[i * 4 + 3];
            if (a == 0) transparentCount++;
            else if (a >= 180) foregroundCount++;
        }

        double transparentRatio = (double)transparentCount / total;
        double foregroundRatio = (double)foregroundCount / total;

        if (transparentRatio < 0.015)
        {
            throw new BackgroundRemovalQualityException(
                "Background removal validation failed: output image has insufficient transparent background.");
        }

        if (foregroundRatio < 0.004)
        {
            throw new BackgroundRemovalQualityException(
                "Background removal validation failed: jewellery subject could not be detected cleanly.");
        }

        // Check outer 2px border perimeter for unremoved solid background blocks
        int borderTotal = 0;
        int borderOpaque = 0;
        for (int y = 0; y < expectedH; y++)
        {
            for (int x = 0; x < expectedW; x++)
            {
                if (x < 2 || x >= expectedW - 2 || y < 2 || y >= expectedH - 2)
                {
                    borderTotal++;
                    if (rgba[(y * expectedW + x) * 4 + 3] >= 200)
                    {
                        borderOpaque++;
                    }
                }
            }
        }

        if (borderTotal > 0 && (double)borderOpaque / borderTotal > 0.65)
        {
            throw new BackgroundRemovalQualityException(
                "Background removal validation failed: excessive background remnants detected along image borders.");
        }
    }

    public void Dispose()
    {
        _session?.Dispose();
        _initLock.Dispose();
        _inferenceLock.Dispose();
    }
}
