namespace TryonBackend.Services;

public static class ProductImageNamingHelper
{
    /// <summary>
    /// Converts a product ItemCode into a safe file name stem.
    /// </summary>
    public static string SanitizeItemCode(string? itemCode, int productId)
    {
        var raw = (itemCode ?? string.Empty).Trim();
        if (string.IsNullOrEmpty(raw))
            return $"product-{productId}";

        var invalid = Path.GetInvalidFileNameChars();
        var chars = raw.Select(ch => invalid.Contains(ch) || char.IsWhiteSpace(ch) ? '_' : ch).ToArray();
        var clean = new string(chars).Trim('_');
        return string.IsNullOrEmpty(clean) ? $"product-{productId}" : clean;
    }

    /// <summary>
    /// Generates the next unused image file name for a product using its sanitized ItemCode
    /// (e.g. GEM01.png, GEM01_2.png, GEM01_3.png).
    /// </summary>
    public static string GetNextImageFileName(
        string dir,
        string safeItemCode,
        string ext,
        ISet<string>? reservedFileNames = null)
    {
        var normalizedExt = ext.StartsWith('.') ? ext.ToLowerInvariant() : $".{ext.ToLowerInvariant()}";
        var index = 1;
        while (true)
        {
            var candidate = index == 1
                ? $"{safeItemCode}{normalizedExt}"
                : $"{safeItemCode}_{index}{normalizedExt}";

            var existsOnDisk = File.Exists(Path.Combine(dir, candidate));
            var isReserved = reservedFileNames != null && reservedFileNames.Contains(candidate);
            if (!existsOnDisk && !isReserved)
            {
                reservedFileNames?.Add(candidate);
                return candidate;
            }
            index++;
        }
    }
}
