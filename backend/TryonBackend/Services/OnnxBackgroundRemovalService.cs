using System.Buffers;
using System.Runtime.InteropServices;
using Microsoft.ML.OnnxRuntime;
using Microsoft.ML.OnnxRuntime.Tensors;
using SkiaSharp;

namespace TryonBackend.Services;

/// <summary>
/// Fast commercial background removal pipeline powered by IS-Net (<c>isnet-general-use.onnx</c>)
/// with BEN2 fallback, ROI-scoped enclosed cavity/link hole clearing, 3x3 Guided Filter edge locking,
/// isolated dust cleanup, matte color unmixing, and fast Sub-filtered PNG encoding.
/// </summary>
public sealed class OnnxBackgroundRemovalService : IBackgroundRemovalService, IDisposable
{
    private const int ModelSize = 1024;
    private const int MaxWorkingDim = 1536;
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
    private bool _warmedUp;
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
            var session = await GetOrCreateSessionAsync(cancellationToken);
            if (_warmedUp) return;

            // Run one tiny synthetic bitmap through the full pipeline (ONNX + post-proc + PNG encode)
            // so ORT arena buffers, thread pools, and JIT methods are warm before the first upload.
            using var dummy = new SKBitmap(new SKImageInfo(128, 128, SKColorType.Rgba8888, SKAlphaType.Opaque));
            using (var canvas = new SKCanvas(dummy))
            {
                canvas.Clear(SKColors.White);
                using var paint = new SKPaint { Color = SKColors.Goldenrod, IsAntialias = true };
                canvas.DrawCircle(64, 64, 28, paint);
            }

            float[] warmAlpha = await RunSinglePassAsync(session, dummy, cancellationToken);
            _ = FinalizeAndEncodePng(dummy, warmAlpha, null, 128, 128, _useCenterNorm);
            _warmedUp = true;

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

        // STEP 1: Fast decode preserving EXIF orientation, capped to MaxWorkingDim (1536px)
        using var original = DecodeAndOrientBitmap(inputBytes);
        int origW = original.Width;
        int origH = original.Height;

        byte[]? origAlpha = CapturePreexistingAlphaIfAny(original, origW * origH);
        if (origAlpha != null)
        {
            return EncodeFastPng(original);
        }

        // STEP 2: Single high-resolution 1024x1024 segmentation pass (with tiny-subject zoom rescue only)
        float[] alpha = await RunSegmentationAsync(
            session,
            original,
            origW,
            origH,
            cancellationToken);

        // STEP 3-5: ROI-scoped cavity clearing, 3x3 Guided Filter, dust cleanup, unmixing & fast PNG encode
        return FinalizeAndEncodePng(original, alpha, origAlpha, origW, origH, _useCenterNorm);
    }

    private static byte[] EncodeFastPng(SKBitmap bitmap)
    {
        using var skImage = SKImage.FromBitmap(bitmap);
        using var pixmap = skImage.PeekPixels();
        using var encoded = pixmap?.Encode(new SKPngEncoderOptions(SKPngEncoderFilterFlags.Sub, 3))
            ?? skImage.Encode(SKEncodedImageFormat.Png, 100)
            ?? throw new InvalidOperationException("Failed to encode transparent PNG output.");
        return encoded.ToArray();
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
        int totalPixels = origW * origH;

        if (!TryGetTightForegroundRoi(alpha, origW, origH, pad: 10, out var roi))
        {
            // Keep validation failure behavior identical when subject is completely absent
            byte[] emptyRgba = new byte[totalPixels * 4];
            emptyRgba.CopyTo(rgbaSpan);
            byte[] emptyPng = EncodeFastPng(original);
            ValidateProcessedOutput(rgbaSpan, emptyPng, origW, origH);
            return emptyPng;
        }

        int rw = roi.Width;
        int rh = roi.Height;
        int rn = rw * rh;

        float[] roiAlpha = ArrayPool<float>.Shared.Rent(rn);
        byte[] roiSrcRgba = ArrayPool<byte>.Shared.Rent(rn * 4);
        byte[]? roiOrigAlpha = origAlpha != null ? ArrayPool<byte>.Shared.Rent(rn) : null;
        bool[] extBg = ArrayPool<bool>.Shared.Rent(rn);
        int[] bfsQueue = ArrayPool<int>.Shared.Rent(rn);

        try
        {
            // Copy tightly cropped ROI slices
            int srcByteLen = totalPixels * 4;
            byte[] fullSrc = ArrayPool<byte>.Shared.Rent(srcByteLen);
            byte[] fullDst = ArrayPool<byte>.Shared.Rent(srcByteLen);
            try
            {
                rgbaSpan.CopyTo(fullSrc);
                Array.Clear(fullDst, 0, srcByteLen);

                for (int ry = 0; ry < rh; ry++)
                {
                    int fullRow = (roi.Top + ry) * origW + roi.Left;
                    int roiRow = ry * rw;
                    Array.Copy(alpha, fullRow, roiAlpha, roiRow, rw);
                    Buffer.BlockCopy(fullSrc, fullRow * 4, roiSrcRgba, roiRow * 4, rw * 4);
                    if (roiOrigAlpha != null && origAlpha != null)
                    {
                        Buffer.BlockCopy(origAlpha, fullRow, roiOrigAlpha, roiRow, rw);
                    }
                }

                // Shared exterior background flood fill on ROI (reused by cavity clearing & crystal lock)
                Array.Clear(extBg, 0, rn);
                int qTail = ComputeExteriorBackgroundMask(roiAlpha, rw, rh, extBg, bfsQueue);

                if (clearCavities)
                {
                    ClearEnclosedBackgroundCavitiesRoi(roiSrcRgba, roiAlpha, rw, rh, extBg, bfsQueue, qTail);
                }

                RefineAlphaGeminiGradeRoi(roiSrcRgba, roiAlpha, rw, rh, extBg);
                RemoveIsolatedDustSpecksRoi(roiAlpha, rw, rh, bfsQueue);
                UnmixEdgeColorsRoi(roiSrcRgba, roiAlpha, roiOrigAlpha, rw, rh, fullDst, origW, roi.Left, roi.Top);

                fullDst.AsSpan(0, srcByteLen).CopyTo(rgbaSpan);
            }
            finally
            {
                ArrayPool<byte>.Shared.Return(fullSrc);
                ArrayPool<byte>.Shared.Return(fullDst);
            }
        }
        finally
        {
            ArrayPool<float>.Shared.Return(roiAlpha);
            ArrayPool<byte>.Shared.Return(roiSrcRgba);
            if (roiOrigAlpha != null) ArrayPool<byte>.Shared.Return(roiOrigAlpha);
            ArrayPool<bool>.Shared.Return(extBg);
            ArrayPool<int>.Shared.Return(bfsQueue);
        }

        byte[] pngBytes = EncodeFastPng(original);
        ValidateProcessedOutput(rgbaSpan, pngBytes, origW, origH);
        return pngBytes;
    }

    private static byte[]? CapturePreexistingAlphaIfAny(SKBitmap original, int pixelCount)
    {
        var initialSpan = original.GetPixelSpan();
        return HasMeaningfulTransparency(initialSpan)
            ? ExtractAlphaChannel(initialSpan, pixelCount)
            : null;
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
            // BEN2 takes many times longer than IS-Net on CPU, so it is only used when IS-Net
            // is missing and cannot be downloaded; its mere presence must not make uploads slow.
            if (!File.Exists(primaryPath))
            {
                try
                {
                    await DownloadPrimaryModelAsync(primaryPath, cancellationToken);
                }
                catch (Exception ex) when (
                    !cancellationToken.IsCancellationRequested && File.Exists(fallbackPath))
                {
                    _logger.LogWarning(
                        ex,
                        "IS-Net model download failed; using the much slower {Fallback}. Place {Primary} in App_Data to fix this.",
                        FallbackModelFileName,
                        PrimaryModelFileName);
                }
            }
            string chosenPath = File.Exists(primaryPath) ? primaryPath : fallbackPath;

            var options = new Microsoft.ML.OnnxRuntime.SessionOptions
            {
                GraphOptimizationLevel = GraphOptimizationLevel.ORT_ENABLE_ALL,
                EnableCpuMemArena = false,
                EnableMemoryPattern = false,
                IntraOpNumThreads = Math.Max(2, Environment.ProcessorCount),
                InterOpNumThreads = 1,
                ExecutionMode = ExecutionMode.ORT_SEQUENTIAL
            };
            options.AddSessionConfigEntry("session.set_denormal_as_zero", "1");
            options.AddSessionConfigEntry("session.intra_op.allow_spinning", "0");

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

    private async Task DownloadPrimaryModelAsync(string targetPath, CancellationToken cancellationToken)
    {
        Directory.CreateDirectory(_appDataDir);
        _logger.LogInformation("Downloading IS-Net ONNX model to {Path}", targetPath);

        // Download beside the target and rename, so an interrupted download is never loaded as a model
        string partialPath = targetPath + ".part";
        using var http = new HttpClient { Timeout = TimeSpan.FromMinutes(10) };
        await using (var remoteStream = await http.GetStreamAsync(PrimaryModelDownloadUrl, cancellationToken))
        await using (var fileStream = File.Create(partialPath))
        {
            await remoteStream.CopyToAsync(fileStream, cancellationToken);
        }
        File.Move(partialPath, targetPath, overwrite: true);
    }

    private async Task<float[]> RunSegmentationAsync(
        InferenceSession session,
        SKBitmap original,
        int origW,
        int origH,
        CancellationToken cancellationToken)
    {
        float[] globalAlpha = await RunSinglePassAsync(session, original, cancellationToken);

        // Safety fallback only if subject looks tiny (< 0.6%) in a large frame so quality validation won't miss small pieces
        if (Math.Max(origW, origH) >= 1200)
        {
            int fgPixels = 0;
            for (int i = 0; i < globalAlpha.Length; i += 4)
            {
                if (globalAlpha[i] >= 0.5f) fgPixels++;
            }

            double approxRatio = (double)(fgPixels * 4) / globalAlpha.Length;
            if (approxRatio < 0.008 &&
                TryComputeExpandedForegroundRoi(globalAlpha, origW, origH, out var roi) &&
                roi.Width >= 96 && roi.Height >= 96)
            {
                using var cropped = new SKBitmap(
                    new SKImageInfo(roi.Width, roi.Height, SKColorType.Rgba8888, SKAlphaType.Unpremul));
                using (var canvas = new SKCanvas(cropped))
                using (var srcImg = SKImage.FromBitmap(original))
                {
                    canvas.DrawImage(
                        srcImg,
                        new SKRect(roi.Left, roi.Top, roi.Right, roi.Bottom),
                        new SKRect(0, 0, roi.Width, roi.Height),
                        new SKSamplingOptions(SKFilterMode.Linear, SKMipmapMode.Linear));
                }

                float[] roiAlpha = await RunSinglePassAsync(session, cropped, cancellationToken);
                MergeRoiAlpha(globalAlpha, roiAlpha, origW, roi);
            }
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

        float scale = Math.Min((float)ModelSize / srcW, (float)ModelSize / srcH);
        int contentW = Math.Clamp((int)MathF.Round(srcW * scale), 1, ModelSize);
        int contentH = Math.Clamp((int)MathF.Round(srcH * scale), 1, ModelSize);
        int ox = (ModelSize - contentW) / 2;
        int oy = (ModelSize - contentH) / 2;

        SKBitmap? resized = null;
        SKBitmap feedBitmap = source;
        if (srcW != contentW || srcH != contentH)
        {
            resized = source.Resize(
                new SKImageInfo(contentW, contentH, SKColorType.Rgba8888, SKAlphaType.Unpremul),
                new SKSamplingOptions(SKFilterMode.Linear, SKMipmapMode.Linear))
                ?? throw new InvalidOperationException("Failed to resize input bitmap.");
            feedBitmap = resized;
        }

        int plane = ModelSize * ModelSize;
        int tensorLen = 3 * plane;
        int srcByteCount = contentW * contentH * 4;

        float[] tensorData = ArrayPool<float>.Shared.Rent(tensorLen);
        byte[] feedBytes = ArrayPool<byte>.Shared.Rent(srcByteCount);
        float[] modelMask = ArrayPool<float>.Shared.Rent(plane);

        try
        {
            feedBitmap.GetPixelSpan().CopyTo(feedBytes);
            resized?.Dispose();
            resized = null;

            FillClampLetterboxTensor(feedBytes, contentW, contentH, ox, oy, _useCenterNorm, tensorData);

            var inputTensor = new DenseTensor<float>(
                tensorData.AsMemory(0, tensorLen),
                [1, 3, ModelSize, ModelSize]);

            await _inferenceLock.WaitAsync(cancellationToken);
            try
            {
                cancellationToken.ThrowIfCancellationRequested();
                using var results = session.Run(
                    [NamedOnnxValue.CreateFromTensor(_inputName, inputTensor)],
                    [_outputName]);
                _warmedUp = true;
                ExtractProbabilityGrid(results[0], modelMask, plane);
            }
            finally
            {
                _inferenceLock.Release();
            }

            if (contentW == ModelSize && contentH == ModelSize && srcW == ModelSize && srcH == ModelSize)
            {
                float[] exact = new float[plane];
                Array.Copy(modelMask, 0, exact, 0, plane);
                return exact;
            }

            return ResampleRegionBilinear(
                modelMask, ModelSize, ModelSize, ox, oy, contentW, contentH, srcW, srcH);
        }
        finally
        {
            resized?.Dispose();
            ArrayPool<float>.Shared.Return(tensorData);
            ArrayPool<byte>.Shared.Return(feedBytes);
            ArrayPool<float>.Shared.Return(modelMask);
        }
    }

    private static void FillClampLetterboxTensor(
        byte[] bytes,
        int pw,
        int ph,
        int ox,
        int oy,
        bool useCenterNorm,
        float[] dst)
    {
        int plane = ModelSize * ModelSize;
        float meanR = useCenterNorm ? 0.5f : ImageNetMean[0];
        float meanG = useCenterNorm ? 0.5f : ImageNetMean[1];
        float meanB = useCenterNorm ? 0.5f : ImageNetMean[2];
        float invStdR = useCenterNorm ? 1f : 1f / ImageNetStd[0];
        float invStdG = useCenterNorm ? 1f : 1f / ImageNetStd[1];
        float invStdB = useCenterNorm ? 1f : 1f / ImageNetStd[2];
        const float inv255 = 1f / 255f;

        Parallel.For(0, ModelSize, y =>
        {
            int sy = y < oy ? 0 : (y >= oy + ph ? ph - 1 : y - oy);
            int srcRow = sy * pw * 4;
            int dstRow = y * ModelSize;

            // Clamp left margin
            if (ox > 0)
            {
                float r0 = (bytes[srcRow] * inv255 - meanR) * invStdR;
                float g0 = (bytes[srcRow + 1] * inv255 - meanG) * invStdG;
                float b0 = (bytes[srcRow + 2] * inv255 - meanB) * invStdB;
                dst.AsSpan(dstRow, ox).Fill(r0);
                dst.AsSpan(plane + dstRow, ox).Fill(g0);
                dst.AsSpan(2 * plane + dstRow, ox).Fill(b0);
            }

            // Content pixels
            for (int x = 0; x < pw; x++)
            {
                int si = srcRow + x * 4;
                int di = dstRow + ox + x;
                dst[di] = (bytes[si] * inv255 - meanR) * invStdR;
                dst[plane + di] = (bytes[si + 1] * inv255 - meanG) * invStdG;
                dst[2 * plane + di] = (bytes[si + 2] * inv255 - meanB) * invStdB;
            }

            // Clamp right margin
            int rightStart = ox + pw;
            int rightCount = ModelSize - rightStart;
            if (rightCount > 0)
            {
                int lastIdx = srcRow + (pw - 1) * 4;
                float rL = (bytes[lastIdx] * inv255 - meanR) * invStdR;
                float gL = (bytes[lastIdx + 1] * inv255 - meanG) * invStdG;
                float bL = (bytes[lastIdx + 2] * inv255 - meanB) * invStdB;
                dst.AsSpan(dstRow + rightStart, rightCount).Fill(rL);
                dst.AsSpan(plane + dstRow + rightStart, rightCount).Fill(gL);
                dst.AsSpan(2 * plane + dstRow + rightStart, rightCount).Fill(bL);
            }
        });
    }

    private static void ExtractProbabilityGrid(DisposableNamedOnnxValue outputValue, float[] dest, int length)
    {
        float min = float.MaxValue;
        float max = float.MinValue;

        if (outputValue.ElementType == TensorElementType.Float16)
        {
            var t16 = outputValue.AsTensor<Float16>();
            if (t16 is DenseTensor<Float16> dt16)
            {
                var span = dt16.Buffer.Span;
                for (int i = 0; i < length; i++)
                {
                    float v = (float)span[i];
                    dest[i] = v;
                    if (v < min) min = v;
                    if (v > max) max = v;
                }
            }
            else
            {
                int k = 0;
                foreach (var val in t16)
                {
                    if (k >= length) break;
                    float v = (float)val;
                    dest[k++] = v;
                    if (v < min) min = v;
                    if (v > max) max = v;
                }
            }
        }
        else
        {
            var t32 = outputValue.AsTensor<float>();
            if (t32 is DenseTensor<float> dt32)
            {
                dt32.Buffer.Span.Slice(0, length).CopyTo(dest);
            }
            else
            {
                int k = 0;
                foreach (float v in t32)
                {
                    if (k >= length) break;
                    dest[k++] = v;
                }
            }

            for (int i = 0; i < length; i++)
            {
                float v = dest[i];
                if (v < min) min = v;
                if (v > max) max = v;
            }
        }

        bool isLogits = min < -0.02f || max > 1.02f;
        for (int i = 0; i < length; i++)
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

    private static bool TryGetTightForegroundRoi(float[] alpha, int w, int h, int pad, out SKRectI roi)
    {
        int minX = w, maxX = -1, minY = h, maxY = -1;
        for (int y = 0; y < h; y++)
        {
            int row = y * w;
            for (int x = 0; x < w; x++)
            {
                if (alpha[row + x] >= 0.02f)
                {
                    if (x < minX) minX = x;
                    if (x > maxX) maxX = x;
                    if (y < minY) minY = y;
                    if (y > maxY) maxY = y;
                }
            }
        }

        if (maxX < minX || maxY < minY)
        {
            roi = default;
            return false;
        }

        roi = new SKRectI(
            Math.Max(0, minX - pad),
            Math.Max(0, minY - pad),
            Math.Min(w, maxX + 1 + pad),
            Math.Min(h, maxY + 1 + pad));
        return true;
    }

    private static bool TryComputeExpandedForegroundRoi(
        float[] alpha,
        int w,
        int h,
        out SKRectI roi)
    {
        if (!TryGetTightForegroundRoi(alpha, w, h, pad: 0, out var tight))
        {
            roi = default;
            return false;
        }

        int pad = Math.Max(24, (int)(Math.Max(tight.Width, tight.Height) * 0.14f));
        roi = new SKRectI(
            Math.Max(0, tight.Left - pad),
            Math.Max(0, tight.Top - pad),
            Math.Min(w, tight.Right + pad),
            Math.Min(h, tight.Bottom + pad));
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

    private static int ComputeExteriorBackgroundMask(
        float[] alpha,
        int w,
        int h,
        bool[] extBg,
        int[] queue)
    {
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

        return qTail;
    }

    /// <summary>
    /// Clears enclosed background pockets inside ROI (ring holes, chain links) matching the studio backdrop,
    /// while preserving bright faceted diamonds and pearls.
    /// </summary>
    private static void ClearEnclosedBackgroundCavitiesRoi(
        byte[] rgba,
        float[] alpha,
        int w,
        int h,
        bool[] extBg,
        int[] extQueue,
        int extCount)
    {
        if (extCount < 16) return;

        int n = w * h;
        double sr = 0, sg = 0, sb = 0;
        int step = Math.Max(1, extCount / 4096);
        int samples = 0;
        byte minR = 255, minG = 255, minB = 255, maxR = 0, maxG = 0, maxB = 0;
        for (int k = 0; k < extCount; k += step)
        {
            int px = extQueue[k] * 4;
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

        bool[] candidate = ArrayPool<bool>.Shared.Rent(n);
        bool[] visited = ArrayPool<bool>.Shared.Rent(n);
        bool[] clearedMask = ArrayPool<bool>.Shared.Rent(n);
        int[] cq = ArrayPool<int>.Shared.Rent(n);

        try
        {
            Array.Clear(candidate, 0, n);
            Array.Clear(visited, 0, n);
            Array.Clear(clearedMask, 0, n);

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

            int minHoleArea = Math.Max(brightBackdrop ? 32 : 16, (int)(n / (1024f * 1024f) * (brightBackdrop ? 32f : 18f)));

            for (int i = 0; i < n; i++)
            {
                if (!candidate[i] || visited[i]) continue;
                int cHead = 0, cTail = 0;
                cq[cTail++] = i;
                visited[i] = true;
                double sumGrad = 0;
                int flatCore = 0;

                while (cHead < cTail)
                {
                    int cur = cq[cHead++];
                    int cx = cur % w, cy = cur / w;
                    if (cx > 1 && cx < w - 2 && cy > 1 && cy < h - 2)
                    {
                        int px = cur * 4, pxL = px - 4, pxR = px + 4;
                        int g = Math.Abs(rgba[pxR] - rgba[pxL]) + Math.Abs(rgba[pxR + 1] - rgba[pxL + 1]) + Math.Abs(rgba[pxR + 2] - rgba[pxL + 2]);
                        sumGrad += g;
                        if (g <= 12) flatCore++;
                    }
                    if (cx > 0 && candidate[cur - 1] && !visited[cur - 1]) { visited[cur - 1] = true; cq[cTail++] = cur - 1; }
                    if (cx < w - 1 && candidate[cur + 1] && !visited[cur + 1]) { visited[cur + 1] = true; cq[cTail++] = cur + 1; }
                    if (cy > 0 && candidate[cur - w] && !visited[cur - w]) { visited[cur - w] = true; cq[cTail++] = cur - w; }
                    if (cy < h - 1 && candidate[cur + w] && !visited[cur + w]) { visited[cur + w] = true; cq[cTail++] = cur + w; }
                }

                if (cTail >= minHoleArea && flatCore >= cTail * 0.45 && (sumGrad / Math.Max(1, cTail)) < 15.0)
                {
                    for (int k = 0; k < cTail; k++)
                    {
                        int idx = cq[k];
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
        finally
        {
            ArrayPool<bool>.Shared.Return(candidate);
            ArrayPool<bool>.Shared.Return(visited);
            ArrayPool<bool>.Shared.Return(clearedMask);
            ArrayPool<int>.Shared.Return(cq);
        }
    }

    /// <summary>
    /// Encloses semi-transparent diamonds/pearls inside metal bezels and applies ROI-scoped
    /// 3x3 Guided Filter edge locking + studio transition crispness using pooled buffers.
    /// </summary>
    private static void RefineAlphaGeminiGradeRoi(
        byte[] rgba,
        float[] alpha,
        int w,
        int h,
        bool[] exteriorBg)
    {
        int n = w * h;
        EstimateBorderBackgroundColor(rgba, w, h, out float bgR, out float bgG, out float bgB);

        float[] snapshot = ArrayPool<float>.Shared.Rent(n);
        float[] guide = ArrayPool<float>.Shared.Rent(n);
        float[] temp = ArrayPool<float>.Shared.Rent(n);
        float[] meanI = ArrayPool<float>.Shared.Rent(n);
        float[] meanP = ArrayPool<float>.Shared.Rent(n);
        float[] corrII = ArrayPool<float>.Shared.Rent(n);
        float[] corrIp = ArrayPool<float>.Shared.Rent(n);
        float[] meanA = ArrayPool<float>.Shared.Rent(n);
        float[] meanB = ArrayPool<float>.Shared.Rent(n);

        try
        {
            Array.Copy(alpha, 0, snapshot, 0, n);

            Parallel.For(1, h - 1, y =>
            {
                int row = y * w;
                for (int x = 1; x < w - 1; x++)
                {
                    int idx = row + x;
                    float a = snapshot[idx];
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

                        if (!exteriorBg[idx] && a >= 0.42f)
                        {
                            alpha[idx] = Math.Max(a, 0.96f);
                        }
                    }
                }
            });

            // Reuse snapshot as corrIIInput and meanA as corrIpInput before overwriting them with box filter outputs
            const float inv255 = 1f / 255f;
            Parallel.For(0, n, i =>
            {
                int px = i * 4;
                float g = (0.299f * rgba[px] + 0.587f * rgba[px + 1] + 0.114f * rgba[px + 2]) * inv255;
                guide[i] = g;
                snapshot[i] = g * g;
                meanA[i] = g * alpha[i];
            });

            const int radius = 1;
            const float eps = 0.0005f;

            BoxFilterInto(guide, meanI, temp, w, h, radius);
            BoxFilterInto(alpha, meanP, temp, w, h, radius);
            BoxFilterInto(snapshot, corrII, temp, w, h, radius);
            BoxFilterInto(meanA, corrIp, temp, w, h, radius);

            // Reuse snapshot as coefA and corrII as coefB
            Parallel.For(0, n, i =>
            {
                float mI = meanI[i];
                float varI = Math.Max(0f, corrII[i] - mI * mI);
                float covIp = corrIp[i] - mI * meanP[i];
                float a = covIp / (varI + eps);
                snapshot[i] = a;
                corrII[i] = meanP[i] - a * mI;
            });

            BoxFilterInto(snapshot, meanA, temp, w, h, radius);
            BoxFilterInto(corrII, meanB, temp, w, h, radius);

            Parallel.For(0, n, i =>
            {
                float raw = alpha[i];
                float refined = raw;
                if (raw > 0.03f && raw < 0.94f)
                {
                    float guided = Math.Clamp(meanA[i] * guide[i] + meanB[i], 0f, 1f);
                    refined = Math.Clamp(0.40f * raw + 0.60f * guided, 0f, 1f);
                }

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
                    alpha[i] = t * t * (3f - 2f * t);
                }
            });
        }
        finally
        {
            ArrayPool<float>.Shared.Return(snapshot);
            ArrayPool<float>.Shared.Return(guide);
            ArrayPool<float>.Shared.Return(temp);
            ArrayPool<float>.Shared.Return(meanI);
            ArrayPool<float>.Shared.Return(meanP);
            ArrayPool<float>.Shared.Return(corrII);
            ArrayPool<float>.Shared.Return(corrIp);
            ArrayPool<float>.Shared.Return(meanA);
            ArrayPool<float>.Shared.Return(meanB);
        }
    }

    private static void RemoveIsolatedDustSpecksRoi(float[] alpha, int w, int h, int[] q)
    {
        int n = w * h;
        bool[] visited = ArrayPool<bool>.Shared.Rent(n);
        try
        {
            Array.Clear(visited, 0, n);
            for (int i = 0; i < n; i++)
            {
                if (visited[i] || alpha[i] < 0.12f) continue;

                int head = 0, tail = 0;
                q[tail++] = i;
                visited[i] = true;

                while (head < tail)
                {
                    int cur = q[head++];
                    int cx = cur % w;
                    int cy = cur / w;

                    if (cx > 0 && !visited[cur - 1] && alpha[cur - 1] >= 0.12f) { visited[cur - 1] = true; q[tail++] = cur - 1; }
                    if (cx < w - 1 && !visited[cur + 1] && alpha[cur + 1] >= 0.12f) { visited[cur + 1] = true; q[tail++] = cur + 1; }
                    if (cy > 0 && !visited[cur - w] && alpha[cur - w] >= 0.12f) { visited[cur - w] = true; q[tail++] = cur - w; }
                    if (cy < h - 1 && !visited[cur + w] && alpha[cur + w] >= 0.12f) { visited[cur + w] = true; q[tail++] = cur + w; }
                }

                if (tail <= 10)
                {
                    for (int k = 0; k < tail; k++)
                    {
                        alpha[q[k]] = 0f;
                    }
                }
            }
        }
        finally
        {
            ArrayPool<bool>.Shared.Return(visited);
        }
    }

    private static void BoxFilterInto(float[] src, float[] dst, float[] temp, int w, int h, int radius)
    {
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
    }

    private static void UnmixEdgeColorsRoi(
        byte[] roiSrcRgba,
        float[] roiAlpha,
        byte[]? roiOrigAlpha,
        int rw,
        int rh,
        byte[] fullDstRgba,
        int fullW,
        int roiLeft,
        int roiTop)
    {
        EstimateBorderBackgroundColor(roiSrcRgba, rw, rh, out float globalBgR, out float globalBgG, out float globalBgB);

        Parallel.For(0, rh, ry =>
        {
            int rRow = ry * rw;
            int fRow = (roiTop + ry) * fullW + roiLeft;

            for (int rx = 0; rx < rw; rx++)
            {
                int ri = rRow + rx;
                float a = roiAlpha[ri];
                if (roiOrigAlpha != null && roiOrigAlpha[ri] < 255)
                {
                    a *= roiOrigAlpha[ri] / 255f;
                }

                byte outAlpha = (byte)Math.Clamp((int)MathF.Round(a * 255f), 0, 255);
                if (outAlpha == 0) continue;

                int rPx = ri * 4;
                int fPx = (fRow + rx) * 4;

                if (outAlpha >= 248)
                {
                    fullDstRgba[fPx] = roiSrcRgba[rPx];
                    fullDstRgba[fPx + 1] = roiSrcRgba[rPx + 1];
                    fullDstRgba[fPx + 2] = roiSrcRgba[rPx + 2];
                    fullDstRgba[fPx + 3] = outAlpha;
                    continue;
                }

                float sumFgW = 0f, sumFgR = 0f, sumFgG = 0f, sumFgB = 0f;
                float sumBgW = 0f, sumBgR = 0f, sumBgG = 0f, sumBgB = 0f;

                int yMin = Math.Max(0, ry - 4);
                int yMax = Math.Min(rh - 1, ry + 4);
                int xMin = Math.Max(0, rx - 4);
                int xMax = Math.Min(rw - 1, rx + 4);

                for (int ny = yMin; ny <= yMax; ny++)
                {
                    int dy = ny - ry;
                    int nRow = ny * rw;
                    for (int nx = xMin; nx <= xMax; nx++)
                    {
                        int nIdx = nRow + nx;
                        float na = roiAlpha[nIdx];
                        int dx = nx - rx;
                        float distW = 1f / (1f + dx * dx + dy * dy);
                        int nPx = nIdx * 4;

                        if (na >= 0.92f)
                        {
                            float wFg = na * distW;
                            sumFgW += wFg;
                            sumFgR += wFg * roiSrcRgba[nPx];
                            sumFgG += wFg * roiSrcRgba[nPx + 1];
                            sumFgB += wFg * roiSrcRgba[nPx + 2];
                        }
                        else if (na <= 0.02f && (roiOrigAlpha == null || roiOrigAlpha[nIdx] > 200))
                        {
                            sumBgW += distW;
                            sumBgR += distW * roiSrcRgba[nPx];
                            sumBgG += distW * roiSrcRgba[nPx + 1];
                            sumBgB += distW * roiSrcRgba[nPx + 2];
                        }
                    }
                }

                float obsR = roiSrcRgba[rPx];
                float obsG = roiSrcRgba[rPx + 1];
                float obsB = roiSrcRgba[rPx + 2];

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
                    fullDstRgba[fPx] = (byte)Math.Clamp((int)MathF.Round(unmixR * unmixWeight + fR * (1f - unmixWeight)), 0, 255);
                    fullDstRgba[fPx + 1] = (byte)Math.Clamp((int)MathF.Round(unmixG * unmixWeight + fG * (1f - unmixWeight)), 0, 255);
                    fullDstRgba[fPx + 2] = (byte)Math.Clamp((int)MathF.Round(unmixB * unmixWeight + fB * (1f - unmixWeight)), 0, 255);
                }
                else
                {
                    fullDstRgba[fPx] = (byte)MathF.Round(unmixR);
                    fullDstRgba[fPx + 1] = (byte)MathF.Round(unmixG);
                    fullDstRgba[fPx + 2] = (byte)MathF.Round(unmixB);
                }

                fullDstRgba[fPx + 3] = outAlpha;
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

        int srcW = codec.Info.Width;
        int srcH = codec.Info.Height;
        int maxSrc = Math.Max(srcW, srcH);

        int decW = srcW;
        int decH = srcH;
        if (maxSrc > MaxWorkingDim)
        {
            float desiredScale = (float)MaxWorkingDim / maxSrc;
            var scaledSize = codec.GetScaledDimensions(desiredScale);
            if (Math.Max(scaledSize.Width, scaledSize.Height) >= MaxWorkingDim &&
                scaledSize.Width <= srcW &&
                scaledSize.Height <= srcH)
            {
                decW = scaledSize.Width;
                decH = scaledSize.Height;
            }
        }

        var info = new SKImageInfo(decW, decH, SKColorType.Rgba8888, SKAlphaType.Unpremul);
        var bitmap = new SKBitmap(info);
        var result = codec.GetPixels(info, bitmap.GetPixels());
        if (result != SKCodecResult.Success && result != SKCodecResult.IncompleteInput)
        {
            bitmap.Dispose();
            throw new InvalidDataException($"Failed to decode image pixels ({result}).");
        }

        var oriented = ApplyExifOrientation(bitmap, codec.EncodedOrigin);
        int maxOriented = Math.Max(oriented.Width, oriented.Height);
        if (maxOriented <= MaxWorkingDim)
        {
            return oriented;
        }

        double ratio = (double)MaxWorkingDim / maxOriented;
        int targetW = Math.Max(1, (int)Math.Round(oriented.Width * ratio));
        int targetH = Math.Max(1, (int)Math.Round(oriented.Height * ratio));
        var resized = oriented.Resize(
            new SKImageInfo(targetW, targetH, SKColorType.Rgba8888, SKAlphaType.Unpremul),
            new SKSamplingOptions(SKFilterMode.Linear, SKMipmapMode.Linear));
        if (resized != null)
        {
            oriented.Dispose();
            return resized;
        }
        return oriented;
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
