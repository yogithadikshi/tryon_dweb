using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using TryonBackend.Data;
using TryonBackend.Models;
using TryonBackend.Services;

namespace TryonBackend.Controllers;

[ApiController]
[Route("api/products/{productId:int}/images")]
public class ProductImagesController(
    ApplicationDbContext db,
    IWebHostEnvironment env,
    IBackgroundRemovalService backgroundRemoval,
    ILogger<ProductImagesController> logger) : ControllerBase
{
    private static readonly HashSet<string> Exts = new(StringComparer.OrdinalIgnoreCase)
    {
        ".jpg", ".jpeg", ".png", ".webp"
    };

    [HttpGet]
    public async Task<IActionResult> Get(int productId) =>
        Ok(await db.ProductImages
            .Where(x => x.ProductId == productId)
            .OrderBy(x => x.DisplayOrder)
            .ToListAsync());

    [HttpPost]
    [RequestSizeLimit(25 * 1024 * 1024)]
    public async Task<IActionResult> Upload(
        int productId,
        [FromForm] List<IFormFile> files,
        [FromQuery] bool removeBg = true,
        CancellationToken cancellationToken = default)
    {
        var product = await db.Products
            .AsNoTracking()
            .FirstOrDefaultAsync(x => x.ProductId == productId && x.IsActive, cancellationToken);
        if (product == null)
            return NotFound();

        if (files == null || files.Count == 0)
            return BadRequest("Select image files");

        foreach (var f in files)
        {
            if (!Exts.Contains(Path.GetExtension(f.FileName)) || f.Length == 0 || f.Length > 5 * 1024 * 1024)
                return BadRequest("Only JPG/JPEG/PNG/WebP up to 5 MB each are accepted");
        }

        var web = env.WebRootPath ?? Path.Combine(env.ContentRootPath, "wwwroot");
        var dir = Path.Combine(web, "uploads", productId.ToString());
        Directory.CreateDirectory(dir);

        var existingImages = await db.ProductImages
            .Where(x => x.ProductId == productId)
            .ToListAsync(cancellationToken);
        var count = existingImages.Count;
        var safeItemCode = ProductImageNamingHelper.SanitizeItemCode(product.ItemCode, productId);
        var reservedNames = new HashSet<string>(
            existingImages
                .Select(x => Path.GetFileName(x.ImagePath))
                .Where(x => !string.IsNullOrWhiteSpace(x))!,
            StringComparer.OrdinalIgnoreCase);
        var added = new List<ProductImage>();
        var writtenPaths = new List<string>();

        try
        {
            foreach (var f in files)
            {
                string name;
                string fullPath;

                if (removeBg)
                {
                    await using var inputStream = f.OpenReadStream();
                    var processedPngBytes = await backgroundRemoval.RemoveBackgroundToPngAsync(
                        inputStream,
                        cancellationToken);

                    name = ProductImageNamingHelper.GetNextImageFileName(dir, safeItemCode, ".png", reservedNames);
                    fullPath = Path.Combine(dir, name);
                    await System.IO.File.WriteAllBytesAsync(fullPath, processedPngBytes, cancellationToken);
                }
                else
                {
                    var ext = Path.GetExtension(f.FileName).ToLowerInvariant();
                    name = ProductImageNamingHelper.GetNextImageFileName(dir, safeItemCode, ext, reservedNames);
                    fullPath = Path.Combine(dir, name);
                    await using var outStream = System.IO.File.Create(fullPath);
                    await f.CopyToAsync(outStream, cancellationToken);
                }

                writtenPaths.Add(fullPath);

                added.Add(new ProductImage
                {
                    ProductId = productId,
                    ImagePath = $"/uploads/{productId}/{name}",
                    IsPrimary = count == 0 && added.Count == 0,
                    DisplayOrder = count + added.Count + 1,
                    CreatedAt = DateTime.UtcNow
                });
            }

            db.ProductImages.AddRange(added);
            await db.SaveChangesAsync(cancellationToken);
            return Ok(added);
        }
        catch (BackgroundRemovalQualityException ex)
        {
            CleanupFiles(writtenPaths);
            logger.LogWarning(ex, "Background removal quality check failed for product {ProductId}", productId);
            return UnprocessableEntity(new { message = ex.Message });
        }
        catch (InvalidDataException ex)
        {
            CleanupFiles(writtenPaths);
            logger.LogWarning(ex, "Invalid image content uploaded for product {ProductId}", productId);
            return BadRequest("One or more uploaded files could not be decoded as a valid image.");
        }
        catch (Exception ex)
        {
            CleanupFiles(writtenPaths);
            logger.LogError(ex, "Automatic background removal failed for product {ProductId}", productId);
            return StatusCode(500, "Automatic background removal failed. No database records were saved.");
        }
    }

    [HttpPut("{imageId:int}/primary")]
    public async Task<IActionResult> Primary(int productId, int imageId)
    {
        var list = await db.ProductImages.Where(x => x.ProductId == productId).ToListAsync();
        if (!list.Any(x => x.ImageId == imageId))
            return NotFound();

        foreach (var x in list)
            x.IsPrimary = x.ImageId == imageId;

        await db.SaveChangesAsync();
        return Ok(list.First(x => x.ImageId == imageId));
    }

    [HttpDelete("{imageId:int}")]
    public async Task<IActionResult> Delete(int productId, int imageId)
    {
        var x = await db.ProductImages.FirstOrDefaultAsync(x => x.ProductId == productId && x.ImageId == imageId);
        if (x == null)
            return NotFound();

        var web = env.WebRootPath ?? Path.Combine(env.ContentRootPath, "wwwroot");
        var path = Path.Combine(web, x.ImagePath.TrimStart('/').Replace('/', Path.DirectorySeparatorChar));
        if (System.IO.File.Exists(path))
            System.IO.File.Delete(path);

        db.ProductImages.Remove(x);
        await db.SaveChangesAsync();
        return NoContent();
    }

    private static void CleanupFiles(IEnumerable<string> paths)
    {
        foreach (var path in paths)
        {
            try
            {
                if (System.IO.File.Exists(path))
                    System.IO.File.Delete(path);
            }
            catch
            {
                // Best-effort cleanup
            }
        }
    }
}
