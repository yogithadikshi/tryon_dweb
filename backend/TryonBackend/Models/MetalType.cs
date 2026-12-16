namespace TryonBackend.Models;

public class MetalType
{
    public int MetalTypeId { get; set; }

    public string MetalName { get; set; } = string.Empty;

    public bool IsActive { get; set; } = true;
}