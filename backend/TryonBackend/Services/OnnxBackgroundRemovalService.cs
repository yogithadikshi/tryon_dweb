using Microsoft.ML.OnnxRuntime;
using Microsoft.ML.OnnxRuntime.Tensors;
using SkiaSharp;

namespace TryonBackend.Services;

public sealed class OnnxBackgroundRemovalService : IBackgroundRemovalService, IDisposable
{
    private const int ModelSize = 1024;
    private const string ModelFileName = "isnet-general-use.onnx";
    private const string ModelDownloadUrl =
        "https://github.com/danielgatis/rembg/releases/download/v0.0.0/isnet-general-use.onnx";

    private readonly string _modelPath;
    private readonly ILogger<OnnxBackgroundRemovalService> _logger;
    private readonly SemaphoreSlim _initLock = new(1, 1);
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

        // 1. Decode preserving full resolution & EXIF orientation (unpremultiplied RGBA)
        using var original = DecodeAndOrientBitmap(inputBytes);
        int origW = original.Width;
        int origH = original.Height;

        // 2. High-resolution 1024x1024 BiRefNet_lite AI segmentation
        var cubic = new SKSamplingOptions(SKCubicResampler.CatmullRom);
        using var resizedInput = original.Resize(
            new SKImageInfo(ModelSize, ModelSize, SKColorType.Rgba8888, SKAlphaType.Unpremul),
            cubic)
            ?? throw new InvalidOperationException("Failed to resize input image for BiRefNet segmentation.");

        var inputTensor = BuildInputTensor(resizedInput);
        string inputName = session.InputMetadata.Keys.First();

        var inputs = new List<NamedOnnxValue>
        {
            NamedOnnxValue.CreateFromTensor(inputName, inputTensor)
        };

        using var results = session.Run(inputs);
        // IS-Net outputs side predictions d1..d6; d1 (First) is the highest-resolution primary mask.
        var outputTensor = results.First().AsTensor<float>();

        // 3. Convert logits/probabilities to calibrated 1024x1024 alpha mask, resize cleanly to original dims
        float[] upsampledAlpha = UpsampleProbabilityMask(outputTensor, origW, origH, cubic);

        // 4. Refine mask: pinhole highlight recovery, shadow suppression, color-guided joint bilateral matting
        var rgba = original.GetPixelSpan();
        RefineAlphaMask(rgba, upsampledAlpha, origW, origH);

        // 5. Edge color decontamination to eliminate dark/colored background halos
        DecontaminateAndApplyAlpha(rgba, upsampledAlpha, origW, origH);

        // 6. Encode as RGBA PNG
        using var skImage = SKImage.FromBitmap(original);
        using var encoded = skImage.Encode(SKEncodedImageFormat.Png, 100)
            ?? throw new InvalidOperationException("Failed to encode transparent PNG output.");
        byte[] pngBytes = encoded.ToArray();

        // 7. Validate processed output quality before returning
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
                _logger.LogInformation("Downloading BiRefNet_lite ONNX model to {Path}", _modelPath);
                using var http = new HttpClient { Timeout = TimeSpan.FromMinutes(10) };
                await using var remoteStream = await http.GetStreamAsync(ModelDownloadUrl, cancellationToken);
                await using var fileStream = File.Create(_modelPath);
                await remoteStream.CopyToAsync(fileStream, cancellationToken);
            }

            var options = new Microsoft.ML.OnnxRuntime.SessionOptions
            {
                GraphOptimizationLevel = GraphOptimizationLevel.ORT_ENABLE_ALL,
                IntraOpNumThreads = Environment.ProcessorCount
            };
            _session = new InferenceSession(_modelPath, options);
            return _session;
        }
        finally
        {
            _initLock.Release();
        }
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

    private static DenseTensor<float> BuildInputTensor(SKBitmap image)
    {
        var tensor = new DenseTensor<float>(new[] { 1, 3, ModelSize, ModelSize });
        var bytes = image.GetPixelSpan();

        for (int y = 0; y < ModelSize; y++)
        {
            int rowOffset = y * ModelSize * 4;
            for (int x = 0; x < ModelSize; x++)
            {
                int idx = rowOffset + x * 4;
                tensor[0, 0, y, x] = bytes[idx] / 255f - 0.5f;
                tensor[0, 1, y, x] = bytes[idx + 1] / 255f - 0.5f;
                tensor[0, 2, y, x] = bytes[idx + 2] / 255f - 0.5f;
            }
        }

        return tensor;
    }

    private static float[] UpsampleProbabilityMask(
        Tensor<float> outputTensor,
        int targetW,
        int targetH,
        SKSamplingOptions sampling)
    {
        // Detect whether the model output is raw logits (outside [0, 1]) or probabilities
        float min = float.MaxValue;
        float max = float.MinValue;
        for (int y = 0; y < ModelSize; y++)
        {
            for (int x = 0; x < ModelSize; x++)
            {
                float v = outputTensor[0, 0, y, x];
                if (v < min) min = v;
                if (v > max) max = v;
            }
        }

        bool isLogits = min < -0.01f || max > 1.01f;

        using var maskBitmap = new SKBitmap(
            new SKImageInfo(ModelSize, ModelSize, SKColorType.Alpha8, SKAlphaType.Premul));
        var maskSpan = maskBitmap.GetPixelSpan();

        for (int y = 0; y < ModelSize; y++)
        {
            int row = y * ModelSize;
            for (int x = 0; x < ModelSize; x++)
            {
                float raw = outputTensor[0, 0, y, x];
                float prob = isLogits
                    ? 1f / (1f + MathF.Exp(-Math.Clamp(raw, -20f, 20f)))
                    : Math.Clamp(raw, 0f, 1f);
                maskSpan[row + x] = (byte)Math.Clamp((int)MathF.Round(prob * 255f), 0, 255);
            }
        }

        using var resizedMask = (targetW == ModelSize && targetH == ModelSize)
            ? maskBitmap.Copy()
            : maskBitmap.Resize(
                new SKImageInfo(targetW, targetH, SKColorType.Alpha8, SKAlphaType.Premul),
                sampling)
              ?? throw new InvalidOperationException("Failed to resize probability mask.");

        var fullSpan = resizedMask.GetPixelSpan();
        var probs = new float[targetW * targetH];
        for (int i = 0; i < probs.Length; i++)
        {
            probs[i] = fullSpan[i] / 255f;
        }

        return probs;
    }

    private static void RefineAlphaMask(
        ReadOnlySpan<byte> rgba,
        float[] alpha,
        int w,
        int h)
    {
        // Step A: Recover tiny isolated 1-2px specular metal/diamond pinholes surrounded by confident foreground
        var snapshot = (float[])alpha.Clone();
        for (int y = 1; y < h - 1; y++)
        {
            int row = y * w;
            for (int x = 1; x < w - 1; x++)
            {
                int idx = row + x;
                float a = snapshot[idx];
                if (a >= 0.78f || a <= 0.12f) continue;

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
                    alpha[idx] = sumHigh / highCount;
                }
            }
        }

        // Step B: Color-guided joint bilateral alpha matting on uncertain boundary band (0.02 < a < 0.98)
        var guidedInput = (float[])alpha.Clone();
        const int radius = 2; // 5x5 edge-aware filter preserves thin chains & prongs
        const float invTwoSigmaSpatialSq = 1f / (2f * 1.6f * 1.6f);
        const float invTwoSigmaColorSq = 1f / (2f * 24f * 24f);

        for (int y = 0; y < h; y++)
        {
            int row = y * w;
            for (int x = 0; x < w; x++)
            {
                int idx = row + x;
                float centerA = guidedInput[idx];
                if (centerA <= 0.02f || centerA >= 0.98f) continue;

                int cPx = idx * 4;
                int cR = rgba[cPx];
                int cG = rgba[cPx + 1];
                int cB = rgba[cPx + 2];

                float weightSum = 0f;
                float alphaSum = 0f;

                int yMin = Math.Max(0, y - radius);
                int yMax = Math.Min(h - 1, y + radius);
                int xMin = Math.Max(0, x - radius);
                int xMax = Math.Min(w - 1, x + radius);

                for (int ny = yMin; ny <= yMax; ny++)
                {
                    int dy = ny - y;
                    int nRow = ny * w;
                    for (int nx = xMin; nx <= xMax; nx++)
                    {
                        int dx = nx - x;
                        int nIdx = nRow + nx;
                        int nPx = nIdx * 4;

                        int dR = rgba[nPx] - cR;
                        int dG = rgba[nPx + 1] - cG;
                        int dB = rgba[nPx + 2] - cB;
                        float colorDistSq = (dR * dR + dG * dG + dB * dB) / 3f;
                        float spatialDistSq = dx * dx + dy * dy;

                        float weight = MathF.Exp(
                            -(spatialDistSq * invTwoSigmaSpatialSq + colorDistSq * invTwoSigmaColorSq));
                        weightSum += weight;
                        alphaSum += weight * guidedInput[nIdx];
                    }
                }

                if (weightSum > 1e-6f)
                {
                    alpha[idx] = Math.Clamp(alphaSum / weightSum, 0f, 1f);
                }
            }
        }

        // Step C: Suppress faint shadow / background remnant wisps matching background color
        double bgR = 0, bgG = 0, bgB = 0;
        int bgCount = 0;
        for (int i = 0; i < alpha.Length; i += 4)
        {
            if (alpha[i] < 0.04f)
            {
                int px = i * 4;
                bgR += rgba[px];
                bgG += rgba[px + 1];
                bgB += rgba[px + 2];
                bgCount++;
            }
        }
        if (bgCount > 0)
        {
            float meanBgR = (float)(bgR / bgCount);
            float meanBgG = (float)(bgG / bgCount);
            float meanBgB = (float)(bgB / bgCount);

            // Two iterative passes remove faint cast shadows adjacent to background without touching interior metal
            for (int pass = 0; pass < 2; pass++)
            {
                var prevAlpha = (float[])alpha.Clone();
                for (int y = 1; y < h - 1; y++)
                {
                    int row = y * w;
                    for (int x = 1; x < w - 1; x++)
                    {
                        int i = row + x;
                        float a = prevAlpha[i];
                        if (a <= 0.02f || a >= 0.72f) continue;

                        bool touchesBg =
                            prevAlpha[i - 1] < 0.08f || prevAlpha[i + 1] < 0.08f ||
                            prevAlpha[i - w] < 0.08f || prevAlpha[i + w] < 0.08f;
                        if (!touchesBg && a >= 0.36f) continue;

                        int px = i * 4;
                        float distSq =
                            (rgba[px] - meanBgR) * (rgba[px] - meanBgR) +
                            (rgba[px + 1] - meanBgG) * (rgba[px + 1] - meanBgG) +
                            (rgba[px + 2] - meanBgB) * (rgba[px + 2] - meanBgB);
                        float maxDistSq = a < 0.36f ? (3f * 26f * 26f) : (3f * 20f * 20f);
                        if (distSq < maxDistSq)
                        {
                            alpha[i] = 0f;
                        }
                    }
                }
            }
        }

        // Step D: Clean floor/ceiling clamps to eliminate faint background haze
        for (int i = 0; i < alpha.Length; i++)
        {
            float a = alpha[i];
            if (a < 0.04f) alpha[i] = 0f;
            else if (a > 0.96f) alpha[i] = 1f;
        }
    }

    private static void DecontaminateAndApplyAlpha(
        Span<byte> rgba,
        float[] alpha,
        int w,
        int h)
    {
        // Snapshot original colors for nearest-foreground estimation
        byte[] origRgb = new byte[w * h * 3];
        for (int i = 0; i < w * h; i++)
        {
            int px = i * 4;
            int rgb = i * 3;
            origRgb[rgb] = rgba[px];
            origRgb[rgb + 1] = rgba[px + 1];
            origRgb[rgb + 2] = rgba[px + 2];
        }

        for (int y = 0; y < h; y++)
        {
            int row = y * w;
            for (int x = 0; x < w; x++)
            {
                int i = row + x;
                int px = i * 4;
                byte outAlpha = (byte)Math.Clamp((int)MathF.Round(alpha[i] * 255f), 0, 255);

                if (outAlpha == 0)
                {
                    rgba[px] = 0;
                    rgba[px + 1] = 0;
                    rgba[px + 2] = 0;
                    rgba[px + 3] = 0;
                    continue;
                }

                // Preserve original pixel Alpha if input PNG already had lower transparency
                byte combinedAlpha = (byte)((rgba[px + 3] * outAlpha) / 255);
                if (combinedAlpha == 0)
                {
                    rgba[px] = 0;
                    rgba[px + 1] = 0;
                    rgba[px + 2] = 0;
                    rgba[px + 3] = 0;
                    continue;
                }

                // Decontaminate semi-transparent edge pixels using nearest confident foreground color
                if (outAlpha < 245)
                {
                    float sumW = 0f;
                    float sumR = 0f;
                    float sumG = 0f;
                    float sumB = 0f;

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
                            if (na < 0.90f) continue;

                            int dx = nx - x;
                            float wFg = (na * na) / (1f + dx * dx + dy * dy);
                            int nRgb = nIdx * 3;
                            sumW += wFg;
                            sumR += wFg * origRgb[nRgb];
                            sumG += wFg * origRgb[nRgb + 1];
                            sumB += wFg * origRgb[nRgb + 2];
                        }
                    }

                    if (sumW > 1e-5f)
                    {
                        float fgR = sumR / sumW;
                        float fgG = sumG / sumW;
                        float fgB = sumB / sumW;

                        // Stronger decontamination as alpha drops toward edge
                        float blend = 1f - Math.Clamp((outAlpha - 20f) / 225f, 0f, 1f);
                        int cRgb = i * 3;
                        rgba[px] = (byte)Math.Clamp((int)MathF.Round(origRgb[cRgb] * (1f - blend) + fgR * blend), 0, 255);
                        rgba[px + 1] = (byte)Math.Clamp((int)MathF.Round(origRgb[cRgb + 1] * (1f - blend) + fgG * blend), 0, 255);
                        rgba[px + 2] = (byte)Math.Clamp((int)MathF.Round(origRgb[cRgb + 2] * (1f - blend) + fgB * blend), 0, 255);
                    }
                }

                rgba[px + 3] = combinedAlpha;
            }
        }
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
    }
}
