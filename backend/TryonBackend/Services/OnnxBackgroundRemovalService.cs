using Microsoft.ML.OnnxRuntime;
using Microsoft.ML.OnnxRuntime.Tensors;
using SkiaSharp;
using System.Runtime.InteropServices;

namespace TryonBackend.Services;

/// <summary>
/// Fast commercial background removal pipeline powered by IS-Net (<c>isnet-general-use.onnx</c>)
/// with BEN2 fallback, enclosed cavity/link hole clearing, 3x3 Guided Filter edge locking,
/// isolated dust cleanup, and multi-threaded matte color unmixing (&lt; 5s per photo on CPU).
/// </summary>
public sealed class OnnxBackgroundRemovalService : IBackgroundRemovalService, IDisposable
{
    private const int ModelSize = 1024;
    private const string PrimaryModelFileName = "isnet-general-use.onnx";
    private const string FallbackModelFileName = "BEN2_Base.onnx";
    private const string PrimaryModelDownloadUrl =
        "https://github.com/danielgatis/rembg/releases/download/v0.0.0/isnet-general-use.onnx";

    private static readonly float[] ImageNetMean = [0.485f, 0.456f, 0.406f];
    private static readonly float[] ImageNetStd = [0.229f, 0.224f, 0.225f];

    private readonly string _appDataDir;
    private readonly ILogger<OnnxBackgroundRemovalService> _logger;
    private readonly SemaphoreSlim _initLock = new(1, 1);
    private readonly SemaphoreSlim _inferenceLock = new(1, 1);
    private InferenceSession? _session;
    private bool _useCenterNorm = true;
    private string _inputName = string.Empty;
    private string _outputName = string.Empty;

    public OnnxBackgroundRemovalService(
        IWebHostEnvironment env,
        ILogger<OnnxBackgroundRemovalService> logger)
    {
        _appDataDir = Path.Combine(env.ContentRootPath, "App_Data");
        _logger = logger;
    }

    public async Task WarmUpAsync(CancellationToken cancellationToken = default)
    {
        try
        {
            await GetOrCreateSessionAsync(cancellationToken);
            _logger.LogInformation("ONNX background removal model pre-warmed and ready.");
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            _logger.LogWarning(ex, "Deferred ONNX background removal warm-up until first upload.");
        }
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

        byte[]? origAlpha = CapturePreexistingAlphaIfAny(original, origW * origH);
        if (origAlpha != null)
        {
            // Fast-path: image already has a clean transparent background; skip expensive ONNX inference
            using var fastImg = SKImage.FromBitmap(original);
            using var fastData = fastImg.Encode(SKEncodedImageFormat.Png, 100);
            return fastData.ToArray();
        }

        // STEP 2: High-resolution BEN2 segmentation (zooms into small jewellery in >1350px photos only)
        float[] alpha = await RunMultiScaleSegmentationAsync(
            session,
            original,
            origW,
            origH,
            cancellationToken);

        // STEP 3-5: Enclosed cavity hole cleanup, crystal-lock matting, dust cleanup, unmixing & PNG encode
        return FinalizeAndEncodePng(original, alpha, origAlpha, origW, origH, _useCenterNorm);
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
        int origH,
        bool clearCavities)
    {
        var rgbaSpan = original.GetPixelSpan();
        byte[] workRgba = rgbaSpan.ToArray();

        // Clear enclosed ring/bracelet/link background pockets matching the studio backdrop color
        if (clearCavities)
        {
            ClearEnclosedBackgroundCavities(workRgba, alpha, origW, origH);
        }

        // Edge-aware 3x3 Guided Filter + enclosed pearl/diamond interior lock + S-curve crispness
        RefineAlphaGeminiGrade(workRgba, alpha, origW, origH);

        // Strip tiny isolated floating dust specks without touching hanging beads/studs
        RemoveIsolatedDustSpecks(alpha, origW, origH);

        // Multi-threaded matte color unmixing (I = alpha*F + (1-alpha)*B_local)
        UnmixEdgeColorsParallel(workRgba, alpha, origAlpha, origW, origH);

        workRgba.CopyTo(rgbaSpan);

        using var skImage = SKImage.FromBitmap(original);
        using var encoded = skImage.Encode(SKEncodedImageFormat.Png, 100)
            ?? throw new InvalidOperationException("Failed to encode transparent PNG output.");
        byte[] pngBytes = encoded.ToArray();

        ValidateProcessedOutput(rgbaSpan, pngBytes, origW, origH);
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

            string primaryPath = Path.Combine(_appDataDir, PrimaryModelFileName);
            string fallbackPath = Path.Combine(_appDataDir, FallbackModelFileName);
            string chosenPath = File.Exists(primaryPath)
                ? primaryPath
                : (File.Exists(fallbackPath) ? fallbackPath : primaryPath);

            if (!File.Exists(chosenPath))
            {
                Directory.CreateDirectory(_appDataDir);
                _logger.LogInformation("Downloading IS-Net ONNX model to {Path}", chosenPath);
                using var http = new HttpClient { Timeout = TimeSpan.FromMinutes(10) };
                await using var remoteStream = await http.GetStreamAsync(PrimaryModelDownloadUrl, cancellationToken);
                await using var fileStream = File.Create(chosenPath);
                await remoteStream.CopyToAsync(fileStream, cancellationToken);
            }

            // Disable CPU MemArena & MemoryPattern to avoid >1GB pagefile thrashing on 8GB machines
            var options = new Microsoft.ML.OnnxRuntime.SessionOptions
            {
                GraphOptimizationLevel = GraphOptimizationLevel.ORT_ENABLE_ALL,
                EnableCpuMemArena = false,
                EnableMemoryPattern = false,
                IntraOpNumThreads = Math.Max(2, Environment.ProcessorCount)
            };
            _session = new InferenceSession(chosenPath, options);
            _useCenterNorm = Path.GetFileName(chosenPath)
                .Contains("isnet", StringComparison.OrdinalIgnoreCase);
            _inputName = _session.InputMetadata.Keys.First();
            _outputName = _session.OutputMetadata
                .FirstOrDefault(o =>
                    o.Value.Dimensions.Length == 4 &&
                    o.Value.Dimensions[1] == 1 &&
                    (o.Value.Dimensions[2] == ModelSize || o.Value.Dimensions[2] <= 0))
                .Key ?? _session.OutputMetadata.Keys.Last();
            _logger.LogInformation(
                "Loaded ONNX background removal model {Model} (threads={Threads}, output={Output})",
                Path.GetFileName(chosenPath),
                options.IntraOpNumThreads,
                _outputName);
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
        float[] globalAlpha = await RunSinglePassAsync(session, original, cancellationToken);

        // Run second zoomed 1024x1024 pass only for very large (>2200px) photos with small subjects
        if (Math.Max(origW, origH) >= 2200 &&
            TryComputeExpandedForegroundRoi(globalAlpha, origW, origH, out var roi) &&
            roi.Width < origW * 0.44f &&
            roi.Height < origH * 0.44f &&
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

        float[] modelMask = new float[ModelSize * ModelSize];
        DenseTensor<float> inputTensor;

        if (srcW == srcH)
        {
            using var direct = srcW == ModelSize
                ? source.Copy()
                : source.Resize(
                    new SKImageInfo(ModelSize, ModelSize, SKColorType.Rgba8888, SKAlphaType.Unpremul),
                    new SKSamplingOptions(SKFilterMode.Linear, SKMipmapMode.Linear))
                  ?? throw new InvalidOperationException("Failed to resize square input bitmap.");
            inputTensor = BuildNormalizedTensor(direct, _useCenterNorm);
        }
        else
        {
            using var letterbox = CreateClampLetterboxBitmap(
                source, ModelSize, out float padLeft, out float padTop, out float contentW, out float contentH);
            inputTensor = BuildNormalizedTensor(letterbox, _useCenterNorm);

            await _inferenceLock.WaitAsync(cancellationToken);
            try
            {
                cancellationToken.ThrowIfCancellationRequested();
                using var results = session.Run(
                    [NamedOnnxValue.CreateFromTensor(_inputName, inputTensor)],
                    [_outputName]);
                ExtractProbabilityGrid(results[0], modelMask);
            }
            finally
            {
                _inferenceLock.Release();
            }

            return ResampleRegionBilinear(
                modelMask, ModelSize, ModelSize, padLeft, padTop, contentW, contentH, srcW, srcH);
        }

        await _inferenceLock.WaitAsync(cancellationToken);
        try
        {
            cancellationToken.ThrowIfCancellationRequested();
            using var results = session.Run(
                [NamedOnnxValue.CreateFromTensor(_inputName, inputTensor)],
                [_outputName]);
            ExtractProbabilityGrid(results[0], modelMask);
        }
        finally
        {
            _inferenceLock.Release();
        }

        if (srcW == ModelSize && srcH == ModelSize)
        {
            return modelMask;
        }

        return ResampleRegionBilinear(modelMask, ModelSize, ModelSize, 0f, 0f, ModelSize, ModelSize, srcW, srcH);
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

        var sampling = new SKSamplingOptions(SKFilterMode.Linear, SKMipmapMode.Linear);
        var matrix = SKMatrix.CreateScaleTranslation(scale, scale, padLeft, padTop);
        using var paint = new SKPaint
        {
            Shader = srcImg.ToShader(SKShaderTileMode.Clamp, SKShaderTileMode.Clamp, sampling, matrix)
        };
        canvas.DrawRect(0, 0, targetSize, targetSize, paint);

        return dst;
    }

    private static DenseTensor<float> BuildNormalizedTensor(SKBitmap image, bool useCenterNorm)
    {
        var tensor = new DenseTensor<float>([1, 3, ModelSize, ModelSize]);
        var bytes = image.GetPixelSpan().ToArray();
        int plane = ModelSize * ModelSize;

        float meanR = useCenterNorm ? 0.5f : ImageNetMean[0];
        float meanG = useCenterNorm ? 0.5f : ImageNetMean[1];
        float meanB = useCenterNorm ? 0.5f : ImageNetMean[2];
        float stdR = useCenterNorm ? 1.0f : ImageNetStd[0];
        float stdG = useCenterNorm ? 1.0f : ImageNetStd[1];
        float stdB = useCenterNorm ? 1.0f : ImageNetStd[2];

        Parallel.For(0, ModelSize, y =>
        {
            var dst = tensor.Buffer.Span;
            int row = y * ModelSize;
            int pxRow = row * 4;
            for (int x = 0; x < ModelSize; x++)
            {
                int idx = pxRow + x * 4;
                dst[row + x] = (bytes[idx] / 255f - meanR) / stdR;
                dst[plane + row + x] = (bytes[idx + 1] / 255f - meanG) / stdG;
                dst[2 * plane + row + x] = (bytes[idx + 2] / 255f - meanB) / stdB;
            }
        });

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

        Parallel.For(0, dstH, y =>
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
        });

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
        roi = new SKRectI(
            Math.Max(0, minX - pad),
            Math.Max(0, minY - pad),
            Math.Min(w, maxX + 1 + pad),
            Math.Min(h, maxY + 1 + pad));
        return true;
    }

    private static void MergeRoiAlpha(float[] globalAlpha, float[] roiAlpha, int fullW, SKRectI roi)
    {
        int rw = roi.Width;
        int rh = roi.Height;
        int feather = Math.Max(12, Math.Min(rw, rh) / 16);

        Parallel.For(0, rh, ry =>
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
                globalAlpha[gi] = Math.Clamp(gVal * (1f - wx) + Math.Max(rVal, gVal * 0.85f) * wx, 0f, 1f);
            }
        });
    }

    /// <summary>
    /// Clears enclosed background pockets (e.g., center ring/bracelet holes and chain link gaps)
    /// that salient-object models keep opaque, while protecting bright faceted diamonds and pearls.
    /// </summary>
    private static void ClearEnclosedBackgroundCavities(
        byte[] rgba,
        float[] alpha,
        int w,
        int h)
    {
        int n = w * h;
        var extBg = new bool[n];
        var queue = new int[n];
        int qHead = 0, qTail = 0;

        void TrySeedExt(int idx)
        {
            if (!extBg[idx] && alpha[idx] < 0.14f)
            {
                extBg[idx] = true;
                queue[qTail++] = idx;
            }
        }

        for (int x = 0; x < w; x++)
        {
            TrySeedExt(x);
            TrySeedExt((h - 1) * w + x);
        }
        for (int y = 1; y < h - 1; y++)
        {
            TrySeedExt(y * w);
            TrySeedExt(y * w + w - 1);
        }

        while (qHead < qTail)
        {
            int cur = queue[qHead++];
            int cx = cur % w;
            int cy = cur / w;
            if (cx > 0) TrySeedExt(cur - 1);
            if (cx < w - 1) TrySeedExt(cur + 1);
            if (cy > 0) TrySeedExt(cur - w);
            if (cy < h - 1) TrySeedExt(cur + w);
        }

        if (qTail < 16) return;

        double sr = 0, sg = 0, sb = 0;
        int step = Math.Max(1, qTail / 4096);
        int samples = 0;
        byte minR = 255, minG = 255, minB = 255, maxR = 0, maxG = 0, maxB = 0;
        for (int k = 0; k < qTail; k += step)
        {
            int px = queue[k] * 4;
            byte r = rgba[px], g = rgba[px + 1], b = rgba[px + 2];
            sr += r; sg += g; sb += b; samples++;
            if (r < minR) minR = r; if (r > maxR) maxR = r;
            if (g < minG) minG = g; if (g > maxG) maxG = g;
            if (b < minB) minB = b; if (b > maxB) maxB = b;
        }

        float bgR = (float)(sr / samples);
        float bgG = (float)(sg / samples);
        float bgB = (float)(sb / samples);
        bool brightBackdrop = Math.Min(bgR, Math.Min(bgG, bgB)) > 215f;
        float tol = Math.Clamp(
            Math.Max(maxR - minR, Math.Max(maxG - minG, maxB - minB)) * 0.45f + (brightBackdrop ? 13f : 16f),
            16f,
            34f);
        float bMinR = minR - 14f, bMaxR = maxR + 14f;
        float bMinG = minG - 14f, bMaxG = maxG + 14f;
        float bMinB = minB - 14f, bMaxB = maxB + 14f;
        int maxGradSum = brightBackdrop ? 24 : 32;

        var candidate = new bool[n];
        Parallel.For(1, h - 1, y =>
        {
            int row = y * w;
            for (int x = 1; x < w - 1; x++)
            {
                int idx = row + x;
                if (extBg[idx] || alpha[idx] < 0.08f) continue;
                int px = idx * 4;
                float r = rgba[px], g = rgba[px + 1], b = rgba[px + 2];
                if (r < bMinR || r > bMaxR || g < bMinG || g > bMaxG || b < bMinB || b > bMaxB) continue;
                if (Math.Abs(r - bgR) > tol || Math.Abs(g - bgG) > tol || Math.Abs(b - bgB) > tol) continue;

                int pxL = px - 4, pxR = px + 4, pxU = (idx - w) * 4, pxD = (idx + w) * 4;
                int gx = Math.Abs(rgba[pxR] - rgba[pxL]) + Math.Abs(rgba[pxR + 1] - rgba[pxL + 1]) + Math.Abs(rgba[pxR + 2] - rgba[pxL + 2]);
                int gy = Math.Abs(rgba[pxD] - rgba[pxU]) + Math.Abs(rgba[pxD + 1] - rgba[pxU + 1]) + Math.Abs(rgba[pxD + 2] - rgba[pxU + 2]);
                if (gx + gy <= maxGradSum)
                {
                    candidate[idx] = true;
                }
            }
        });

        int minHoleArea = Math.Max(brightBackdrop ? 32 : 16, (int)((w * h) / (1024f * 1024f) * (brightBackdrop ? 32f : 18f)));
        var visited = new bool[n];
        var comp = new List<int>(256);
        var cq = new Queue<int>(256);
        var clearedMask = new bool[n];

        for (int i = 0; i < n; i++)
        {
            if (!candidate[i] || visited[i]) continue;
            comp.Clear();
            cq.Enqueue(i);
            visited[i] = true;
            double sumGrad = 0;
            int flatCore = 0;

            while (cq.Count > 0)
            {
                int cur = cq.Dequeue();
                comp.Add(cur);
                int cx = cur % w, cy = cur / w;
                if (cx > 1 && cx < w - 2 && cy > 1 && cy < h - 2)
                {
                    int px = cur * 4, pxL = px - 4, pxR = px + 4;
                    int g = Math.Abs(rgba[pxR] - rgba[pxL]) + Math.Abs(rgba[pxR + 1] - rgba[pxL + 1]) + Math.Abs(rgba[pxR + 2] - rgba[pxL + 2]);
                    sumGrad += g;
                    if (g <= 12) flatCore++;
                }
                if (cx > 0 && candidate[cur - 1] && !visited[cur - 1]) { visited[cur - 1] = true; cq.Enqueue(cur - 1); }
                if (cx < w - 1 && candidate[cur + 1] && !visited[cur + 1]) { visited[cur + 1] = true; cq.Enqueue(cur + 1); }
                if (cy > 0 && candidate[cur - w] && !visited[cur - w]) { visited[cur - w] = true; cq.Enqueue(cur - w); }
                if (cy < h - 1 && candidate[cur + w] && !visited[cur + w]) { visited[cur + w] = true; cq.Enqueue(cur + w); }
            }

            if (comp.Count >= minHoleArea && flatCore >= comp.Count * 0.45 && (sumGrad / Math.Max(1, comp.Count)) < 15.0)
            {
                for (int k = 0; k < comp.Count; k++)
                {
                    int idx = comp[k];
                    alpha[idx] = 0f;
                    clearedMask[idx] = true;
                }
            }
        }

        Parallel.For(1, h - 1, y =>
        {
            int row = y * w;
            for (int x = 1; x < w - 1; x++)
            {
                int idx = row + x;
                if (clearedMask[idx] || alpha[idx] <= 0f) continue;
                if (!(clearedMask[idx - 1] || clearedMask[idx + 1] || clearedMask[idx - w] || clearedMask[idx + w])) continue;
                int px = idx * 4;
                float dist = (Math.Abs(rgba[px] - bgR) + Math.Abs(rgba[px + 1] - bgG) + Math.Abs(rgba[px + 2] - bgB)) / 3f;
                if (dist < tol * 0.9f)
                {
                    alpha[idx] = Math.Min(alpha[idx], Math.Clamp((dist - 4f) / Math.Max(8f, tol), 0f, 0.38f));
                }
            }
        });
    }

    /// <summary>
    /// Applies tight 3x3 Guided Filter edge locking, encloses semi-transparent white pearls/diamonds
    /// surrounded by solid metal bezels/prongs, and sharpens the outer transition band like studio cutouts.
    /// </summary>
    private static void RefineAlphaGeminiGrade(
        byte[] rgba,
        float[] alpha,
        int w,
        int h)
    {
        int n = w * h;
        EstimateBorderBackgroundColor(rgba, w, h, out float bgR, out float bgG, out float bgB);

        // 1. Exterior BFS flood fill on confident background (a < 0.14) to distinguish open background
        // holes from enclosed translucent white diamonds/pearls inside bezel/claw frames.
        var exteriorBg = new bool[n];
        var queue = new int[n];
        int qHead = 0, qTail = 0;

        void TrySeed(int idx)
        {
            if (!exteriorBg[idx] && alpha[idx] < 0.14f)
            {
                exteriorBg[idx] = true;
                queue[qTail++] = idx;
            }
        }

        for (int x = 0; x < w; x++)
        {
            TrySeed(x);
            TrySeed((h - 1) * w + x);
        }
        for (int y = 1; y < h - 1; y++)
        {
            TrySeed(y * w);
            TrySeed(y * w + w - 1);
        }

        while (qHead < qTail)
        {
            int cur = queue[qHead++];
            int cx = cur % w;
            int cy = cur / w;

            if (cx > 0) TrySeed(cur - 1);
            if (cx < w - 1) TrySeed(cur + 1);
            if (cy > 0) TrySeed(cur - w);
            if (cy < h - 1) TrySeed(cur + w);
        }

        // 2. Solidify white crystal/diamond/pearl interiors enclosed inside metal bezels/prongs
        var snapshot = (float[])alpha.Clone();
        Parallel.For(1, h - 1, y =>
        {
            int row = y * w;
            for (int x = 1; x < w - 1; x++)
            {
                int idx = row + x;
                float a = snapshot[idx];

                // Case A: Small specular pinhole surrounded closely by dense foreground
                if (a < 0.85f)
                {
                    int highCount = 0;
                    float sumHigh = 0f;
                    for (int dy = -1; dy <= 1; dy++)
                    {
                        int nRow = (y + dy) * w;
                        for (int dx = -1; dx <= 1; dx++)
                        {
                            if (dx == 0 && dy == 0) continue;
                            float na = snapshot[nRow + x + dx];
                            if (na >= 0.88f)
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
                        if ((dR * dR + dG * dG + dB * dB) / 3f > 16f * 16f)
                        {
                            alpha[idx] = sumHigh / highCount;
                            continue;
                        }
                    }

                    // Case B: Enclosed translucent stone/pearl NOT touching exterior background
                    if (!exteriorBg[idx] && a >= 0.42f)
                    {
                        alpha[idx] = Math.Max(a, 0.96f);
                    }
                }
            }
        });

        // 3. Tight 3x3 Guided Filter (radius=1, eps=0.0005) locks edge transitions cleanly to real RGB edges
        var guide = new float[n];
        Parallel.For(0, n, i =>
        {
            int px = i * 4;
            guide[i] = (0.299f * rgba[px] + 0.587f * rgba[px + 1] + 0.114f * rgba[px + 2]) / 255f;
        });

        const int radius = 1;
        const float eps = 0.0005f;

        float[] meanI = BoxFilter(guide, w, h, radius);
        float[] meanP = BoxFilter(alpha, w, h, radius);

        var corrIIInput = new float[n];
        var corrIpInput = new float[n];
        Parallel.For(0, n, i =>
        {
            corrIIInput[i] = guide[i] * guide[i];
            corrIpInput[i] = guide[i] * alpha[i];
        });

        float[] corrII = BoxFilter(corrIIInput, w, h, radius);
        float[] corrIp = BoxFilter(corrIpInput, w, h, radius);

        var coefA = new float[n];
        var coefB = new float[n];
        Parallel.For(0, n, i =>
        {
            float varI = Math.Max(0f, corrII[i] - meanI[i] * meanI[i]);
            float covIp = corrIp[i] - meanI[i] * meanP[i];
            float a = covIp / (varI + eps);
            coefA[i] = a;
            coefB[i] = meanP[i] - a * meanI[i];
        });

        float[] meanA = BoxFilter(coefA, w, h, radius);
        float[] meanB = BoxFilter(coefB, w, h, radius);

        // 4. Crisp transition tightening on boundary pixels: strips soft studio halo while keeping smooth antialiasing
        Parallel.For(0, n, i =>
        {
            float raw = alpha[i];
            float refined = raw;
            if (raw > 0.03f && raw < 0.94f)
            {
                float guided = Math.Clamp(meanA[i] * guide[i] + meanB[i], 0f, 1f);
                refined = Math.Clamp(0.40f * raw + 0.60f * guided, 0f, 1f);
            }

            // Crisp ramp eliminates 2px hazy background veil around chains & pearls
            if (refined <= 0.055f)
            {
                alpha[i] = 0f;
            }
            else if (refined >= 0.91f)
            {
                alpha[i] = 1f;
            }
            else
            {
                float t = (refined - 0.055f) / (0.91f - 0.055f);
                // Mild S-curve preserves delicate anti-aliased edge while crisp-locking edges
                alpha[i] = t * t * (3f - 2f * t);
            }
        });
    }

    /// <summary>
    /// Removes tiny disconnected dust specks (<= 10px) while keeping all genuine beads,
    /// hanging drops, and delicate earring pieces intact.
    /// </summary>
    private static void RemoveIsolatedDustSpecks(float[] alpha, int w, int h)
    {
        int n = w * h;
        var visited = new bool[n];
        var comp = new List<int>(64);
        var q = new Queue<int>(64);

        for (int i = 0; i < n; i++)
        {
            if (visited[i] || alpha[i] < 0.12f) continue;

            comp.Clear();
            q.Enqueue(i);
            visited[i] = true;

            while (q.Count > 0)
            {
                int cur = q.Dequeue();
                comp.Add(cur);
                int cx = cur % w;
                int cy = cur / w;

                if (cx > 0 && !visited[cur - 1] && alpha[cur - 1] >= 0.12f) { visited[cur - 1] = true; q.Enqueue(cur - 1); }
                if (cx < w - 1 && !visited[cur + 1] && alpha[cur + 1] >= 0.12f) { visited[cur + 1] = true; q.Enqueue(cur + 1); }
                if (cy > 0 && !visited[cur - w] && alpha[cur - w] >= 0.12f) { visited[cur - w] = true; q.Enqueue(cur - w); }
                if (cy < h - 1 && !visited[cur + w] && alpha[cur + w] >= 0.12f) { visited[cur + w] = true; q.Enqueue(cur + w); }
            }

            if (comp.Count <= 10)
            {
                for (int k = 0; k < comp.Count; k++)
                {
                    alpha[comp[k]] = 0f;
                }
            }
        }
    }

    private static float[] BoxFilter(float[] src, int w, int h, int radius)
    {
        var temp = new float[w * h];
        var dst = new float[w * h];

        Parallel.For(0, h, y =>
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
        });

        Parallel.For(0, w, x =>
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
        });

        return dst;
    }

    /// <summary>
    /// Strips dark/colored/white background rim halos via parallel alpha-matte color unmixing:
    ///   F = clamp((I - (1 - alpha) * B_local) / alpha)
    /// </summary>
    private static void UnmixEdgeColorsParallel(
        byte[] rgba,
        float[] alpha,
        byte[]? origInputAlpha,
        int w,
        int h)
    {
        int total = w * h;
        byte[] origRgb = new byte[total * 3];
        Parallel.For(0, total, i =>
        {
            int px = i * 4;
            int rgb = i * 3;
            origRgb[rgb] = rgba[px];
            origRgb[rgb + 1] = rgba[px + 1];
            origRgb[rgb + 2] = rgba[px + 2];
        });

        EstimateBorderBackgroundColor(rgba, w, h, out float globalBgR, out float globalBgG, out float globalBgB);

        Parallel.For(0, h, y =>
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

                if (outAlpha < 248)
                {
                    float sumFgW = 0f, sumFgR = 0f, sumFgG = 0f, sumFgB = 0f;
                    float sumBgW = 0f, sumBgR = 0f, sumBgG = 0f, sumBgB = 0f;

                    int yMin = Math.Max(0, y - 4);
                    int yMax = Math.Min(h - 1, y + 4);
                    int xMin = Math.Max(0, x - 4);
                    int xMax = Math.Min(w - 1, x + 4);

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
                            else if (na <= 0.02f && (origInputAlpha == null || origInputAlpha[nIdx] > 200))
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

                    float alphaSafe = Math.Max(a, 0.28f);
                    float unmixR = Math.Clamp((obsR - (1f - a) * bR) / alphaSafe, 0f, 255f);
                    float unmixG = Math.Clamp((obsG - (1f - a) * bG) / alphaSafe, 0f, 255f);
                    float unmixB = Math.Clamp((obsB - (1f - a) * bB) / alphaSafe, 0f, 255f);

                    if (sumFgW > 1e-5f)
                    {
                        float fR = sumFgR / sumFgW;
                        float fG = sumFgG / sumFgW;
                        float fB = sumFgB / sumFgW;

                        float unmixWeight = Math.Clamp((a - 0.14f) / 0.56f, 0.18f, 0.85f);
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
        });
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
        if (pngBytes.Length < 33 ||
            pngBytes[0] != 0x89 || pngBytes[1] != 0x50 || pngBytes[2] != 0x4E || pngBytes[3] != 0x47 ||
            pngBytes[12] != (byte)'I' || pngBytes[13] != (byte)'H' || pngBytes[14] != (byte)'D' || pngBytes[15] != (byte)'R')
        {
            throw new BackgroundRemovalQualityException("Generated PNG output is empty or corrupted.");
        }

        int encodedW = (pngBytes[16] << 24) | (pngBytes[17] << 16) | (pngBytes[18] << 8) | pngBytes[19];
        int encodedH = (pngBytes[20] << 24) | (pngBytes[21] << 16) | (pngBytes[22] << 8) | pngBytes[23];
        if (encodedW != expectedW || encodedH != expectedH)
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
