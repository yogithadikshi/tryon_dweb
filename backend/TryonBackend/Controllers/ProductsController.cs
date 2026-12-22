
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using TryonBackend.Data;
using TryonBackend.DTOs;
using TryonBackend.Models;

namespace TryonBackend.Controllers;

[ApiController]
[Route("api/products")]
public class ProductsController(ApplicationDbContext db) : ControllerBase
{
    // GET: api/products
    [HttpGet]
    public async Task<IActionResult> All(  
        [FromQuery] string? search,
        [FromQuery] int? genderId,
        [FromQuery] int? categoryId,
        [FromQuery] int pageNumber = 1,
        [FromQuery] int pageSize = 10)
    {
        // Validate pagination
        if (pageNumber < 1 || pageSize < 1)
        {
            return BadRequest(new
            {
                success = false,
                message = "Page number and page size must be greater than zero"
            });
        }

        var q = db.Products
            .AsNoTracking()
            .Where(x =>
                x.IsActive &&
                x.GenderCategory!.IsActive &&
                x.GenderCategory.Gender!.IsActive &&
                x.GenderCategory.Category!.IsActive);

        // Search by product name or item code
        if (!string.IsNullOrWhiteSpace(search))
        {
            var searchText = search.Trim();

            q = q.Where(x =>
                x.ProductName.Contains(searchText) ||
                x.ItemCode.Contains(searchText));
        }

        // Filter by gender
        if (genderId.HasValue)
        {
            q = q.Where(x =>
                x.GenderCategory!.GenderId == genderId.Value);
        }

        // Filter by category
        if (categoryId.HasValue)
        {
            q = q.Where(x =>
                x.GenderCategory!.CategoryId == categoryId.Value);
        }

        // Total count before pagination
        var totalRecords = await q.CountAsync();

        // Pagination (derive PrimaryImage from Images in memory to avoid an extra correlated SQL subquery per row)
        var rows = await q
            .OrderBy(x => x.ProductId)
            .Skip((pageNumber - 1) * pageSize)
            .Take(pageSize)
            .Select(x => new
            {
                x.ProductId,
                x.ProductName,
                x.ItemCode,
                x.MetalType,
                x.Description,
                x.GenderCategoryId,

                Gender = x.GenderCategory!.Gender!.GenderName,
                Category = x.GenderCategory!.Category!.CategoryName,

                Images = x.Images
                    .OrderBy(i => i.DisplayOrder)
                    .Select(i => new
                    {
                        i.ImageId,
                        i.ImagePath,
                        i.IsPrimary,
                        i.DisplayOrder
                    })
                    .ToList()
            })
            .ToListAsync();

        var data = rows.Select(x => new
        {
            x.ProductId,
            x.ProductName,
            x.ItemCode,
            x.MetalType,
            x.Description,
            x.GenderCategoryId,
            x.Gender,
            x.Category,
            PrimaryImage = x.Images.FirstOrDefault(i => i.IsPrimary)?.ImagePath,
            x.Images
        }).ToList();

        return Ok(new
        {
            success = true,
            message = "Products fetched successfully",
            pagination = new
            {
                pageNumber,
                pageSize,
                totalRecords,
                totalPages = (int)Math.Ceiling(
                    totalRecords / (double)pageSize)
            },
            data
        });
    }

    // GET: api/products/{id}
    [HttpGet("{id:int}")]
    public async Task<IActionResult> Get(int id)
    {
        var product = await db.Products
            .Where(x => x.ProductId == id)
            .Select(x => new
            {
                x.ProductId,
                x.ProductName,
                x.ItemCode,
                x.MetalType,
                x.Description,
                x.IsActive,
                x.GenderCategoryId,

                Gender = x.GenderCategory!.Gender!.GenderName,
                Category = x.GenderCategory!.Category!.CategoryName,

                PrimaryImage = x.Images
                    .Where(i => i.IsPrimary)
                    .Select(i => i.ImagePath)
                    .FirstOrDefault(),

                Images = x.Images
                    .OrderBy(i => i.DisplayOrder)
                    .Select(i => new
                    {
                        i.ImageId,
                        i.ImagePath,
                        i.IsPrimary,
                        i.DisplayOrder
                    })
                    .ToList()
            })
            .AsNoTracking()
            .FirstOrDefaultAsync();

        if (product == null)
            return NotFound();

        return Ok(product);
    }

    // POST: api/products
    [HttpPost]
    public async Task<IActionResult> Create(ProductRequest r)
    {
        if (!await db.GenderCategories.AnyAsync(
            x => x.GenderCategoryId == r.GenderCategoryId && x.IsActive))
        {
            return BadRequest(new
            {
                message = "Active GenderCategoryId not found"
            });
        }

        var trimmedItemCode = r.ItemCode.Trim();
        var existing = await db.Products
            .FirstOrDefaultAsync(x => x.ItemCode == trimmedItemCode);

        if (existing != null)
        {
            if (existing.IsActive)
            {
                return Conflict(new
                {
                    message = $"ItemCode '{trimmedItemCode}' already exists. Use a different Item Code or edit the existing product."
                });
            }

            // Reactivate a previously deactivated product when recreated with its ItemCode,
            // clearing stale image records so newly uploaded assets become primary.
            var staleImages = await db.ProductImages
                .Where(img => img.ProductId == existing.ProductId)
                .ToListAsync();
            if (staleImages.Count > 0)
            {
                db.ProductImages.RemoveRange(staleImages);
            }

            existing.GenderCategoryId = r.GenderCategoryId;
            existing.ProductName = r.ProductName.Trim();
            existing.MetalType = r.MetalType.Trim();
            existing.Description = r.Description;
            existing.IsActive = true;
            existing.UpdatedAt = DateTime.UtcNow;

            await db.SaveChangesAsync();

            return CreatedAtAction(
                nameof(Get),
                new { id = existing.ProductId },
                new
                {
                    message = "Product created successfully",
                    existing.ProductId,
                    existing.ProductName,
                    existing.ItemCode,
                    existing.MetalType,
                    existing.Description,
                    existing.GenderCategoryId
                });
        }

        var product = new Product
        {
            GenderCategoryId = r.GenderCategoryId,
            ProductName = r.ProductName.Trim(),
            ItemCode = trimmedItemCode,
            MetalType = r.MetalType.Trim(),
            Description = r.Description,
            CreatedAt = DateTime.UtcNow
        };

        db.Products.Add(product);
        await db.SaveChangesAsync();

        return CreatedAtAction(
            nameof(Get),
            new { id = product.ProductId },
            new
            {
                message = "Product created successfully",
                product.ProductId,
                product.ProductName,
                product.ItemCode,
                product.MetalType,
                product.Description,
                product.GenderCategoryId
            });
    }

    // PUT: api/products/{id}
    [HttpPut("{id:int}")]
    public async Task<IActionResult> Update(int id, ProductRequest r)
    {
        var product = await db.Products.FindAsync(id);

        if (product == null)
            return NotFound();

        if (!await db.GenderCategories.AnyAsync(
            x => x.GenderCategoryId == r.GenderCategoryId && x.IsActive))
        {
            return BadRequest(new
            {
                message = "Active GenderCategoryId not found"
            });
        }

        if (await db.Products.AnyAsync(
            x => x.ProductId != id &&
                 x.ItemCode == r.ItemCode.Trim()))
        {
            return Conflict(new
            {
                message = "ItemCode already exists"
            });
        }

        product.GenderCategoryId = r.GenderCategoryId;
        product.ProductName = r.ProductName.Trim();
        product.ItemCode = r.ItemCode.Trim();
        product.MetalType = r.MetalType.Trim();
        product.Description = r.Description;
        product.UpdatedAt = DateTime.UtcNow;

        await db.SaveChangesAsync();

        return Ok(new
        {
            message = "Product updated successfully",
            product.ProductId,
            product.ProductName,
            product.ItemCode,
            product.MetalType,
            product.Description,
            product.GenderCategoryId
        });
    }

    // DELETE: api/products/{id}
    [HttpDelete("{id:int}")]
    public async Task<IActionResult> Delete(int id)
    {
        var product = await db.Products.FindAsync(id);

        if (product == null)
            return NotFound();

        product.IsActive = false;
        product.UpdatedAt = DateTime.UtcNow;

        await db.SaveChangesAsync();

        return NoContent();
    }
}
