namespace TryonBackend.Services;

public interface IBackgroundRemovalService
{
    Task<byte[]> RemoveBackgroundToPngAsync(
        Stream imageStream,
        CancellationToken cancellationToken = default);
}
