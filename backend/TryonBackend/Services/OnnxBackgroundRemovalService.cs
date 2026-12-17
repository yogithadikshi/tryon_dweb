using Microsoft.ML.OnnxRuntime;
using Microsoft.ML.OnnxRuntime.Tensors;
using SkiaSharp;

namespace TryonBackend.Services;

public sealed class OnnxBackgroundRemovalService : IBackgroundRemovalService, IDisposable
{
    private const int ModelSize = 1024;
    private const string ModelFileName = "rmbg-1.4-quantized.onnx";
    private const string ModelDownloadUrl =
        "https://huggingface.co/briaai/RMBG-1.4/resolve/main/onnx/model_quantized.onnx";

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

        using var original = DecodeAndOrientBitmap(inputBytes);
        int origWidth = original.Width;
        int origHeight = original.Height;

        var cubic = new SKSamplingOptions(SKCubicResampler.CatmullRom);
        using var resizedInput = original.Resize(
            new SKImageInfo(ModelSize, ModelSize, SKColorType.Rgba8888, SKAlphaType.Unpremul),
            cubic)
            ?? throw new InvalidOperationException("Failed to resize input image for background removal.");

        var inputTensor = BuildInputTensor(resizedInput);
        string inputName = session.InputMetadata.Keys.First();
        string outputName = session.OutputMetadata.Keys.First();

        var inputs = new List<NamedOnnxValue>
        {
            NamedOnnxValue.CreateFromTensor(inputName, inputTensor)
        };

        using var results = session.Run(inputs);
        var outputTensor = results.First(r => r.Name == outputName).AsTensor<float>();

        using var rawMask = BuildMaskBitmap(outputTensor);
        using var fullMask = (origWidth == ModelSize && origHeight == ModelSize)
            ? rawMask.Copy()
            : rawMask.Resize(
                new SKImageInfo(origWidth, origHeight, SKColorType.Alpha8, SKAlphaType.Premul),
                cubic)
              ?? throw new InvalidOperationException("Failed to resize alpha mask.");

        ApplyAlphaMask(original, fullMask);

        using var image = SKImage.FromBitmap(original);
        using var encoded = image.Encode(SKEncodedImageFormat.Png, 100)
            ?? throw new InvalidOperationException("Failed to encode transparent PNG output.");
        return encoded.ToArray();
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
                _logger.LogInformation("Downloading RMBG-1.4 ONNX model to {Path}", _modelPath);
                using var http = new HttpClient { Timeout = TimeSpan.FromMinutes(5) };
                await using var remoteStream = await http.GetStreamAsync(ModelDownloadUrl, cancellationToken);
                await using var fileStream = File.Create(_modelPath);
                await remoteStream.CopyToAsync(fileStream, cancellationToken);
            }

            var options = new Microsoft.ML.OnnxRuntime.SessionOptions
            {
                GraphOptimizationLevel = GraphOptimizationLevel.ORT_ENABLE_ALL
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
            canvas.DrawImage(srcImg, 0, 0);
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

    private static SKBitmap BuildMaskBitmap(Tensor<float> outputTensor)
    {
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

        float range = max - min;
        var mask = new SKBitmap(new SKImageInfo(ModelSize, ModelSize, SKColorType.Alpha8, SKAlphaType.Premul));
        var span = mask.GetPixelSpan();

        for (int y = 0; y < ModelSize; y++)
        {
            int rowOffset = y * ModelSize;
            for (int x = 0; x < ModelSize; x++)
            {
                float v = outputTensor[0, 0, y, x];
                float norm = range > 1e-6f ? (v - min) / range : Math.Clamp(v, 0f, 1f);
                span[rowOffset + x] = (byte)Math.Clamp((int)MathF.Round(norm * 255f), 0, 255);
            }
        }

        return mask;
    }

    private static void ApplyAlphaMask(SKBitmap target, SKBitmap mask)
    {
        var rgba = target.GetPixelSpan();
        var alpha = mask.GetPixelSpan();
        int pixelCount = target.Width * target.Height;

        for (int i = 0; i < pixelCount; i++)
        {
            byte m = alpha[i];
            int pxIdx = i * 4;

            if (m < 10)
            {
                rgba[pxIdx] = 0;
                rgba[pxIdx + 1] = 0;
                rgba[pxIdx + 2] = 0;
                rgba[pxIdx + 3] = 0;
                continue;
            }

            byte cleanMask = m > 245 ? (byte)255 : m;
            byte combinedAlpha = (byte)((rgba[pxIdx + 3] * cleanMask) / 255);
            if (combinedAlpha == 0)
            {
                rgba[pxIdx] = 0;
                rgba[pxIdx + 1] = 0;
                rgba[pxIdx + 2] = 0;
                rgba[pxIdx + 3] = 0;
            }
            else
            {
                rgba[pxIdx + 3] = combinedAlpha;
            }
        }
    }

    public void Dispose()
    {
        _session?.Dispose();
        _initLock.Dispose();
    }
}
