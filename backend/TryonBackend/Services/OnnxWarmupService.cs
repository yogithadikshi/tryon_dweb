namespace TryonBackend.Services;

public sealed class OnnxWarmupService(OnnxBackgroundRemovalService bgRemoval) : BackgroundService
{
    protected override Task ExecuteAsync(CancellationToken stoppingToken) =>
        Task.Run(() => bgRemoval.WarmUpAsync(stoppingToken), stoppingToken);
}
