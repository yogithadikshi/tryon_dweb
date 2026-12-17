namespace TryonBackend.Services;

public sealed class BackgroundRemovalQualityException(string message)
    : InvalidOperationException(message);
