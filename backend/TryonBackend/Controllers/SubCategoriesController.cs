using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using TryonBackend.Data;
using TryonBackend.DTOs;
using TryonBackend.Models;

namespace TryonBackend.Controllers;

[ApiController]
[Route("api/subcategories")]
public class SubCategoriesController(ApplicationDbContext db) : ControllerBase
{
    // GET: api/subcategories
    [HttpGet]
    public async Task<IActionResult> All()
    {
        var items = await db.CategorySubCategories
            .AsNoTracking()
            .Where(x =>
                x.IsActive &&
                x.GenderCategory!.IsActive &&
                x.GenderCategory.Gender!.IsActive &&
                x.GenderCategory.Category!.IsActive)
            .OrderBy(x => x.GenderCategoryId)
            .ThenBy(x => x.SubCategoryId)
            .Select(x => new
            {
                x.SubCategoryId,
                x.GenderCategoryId,
                GenderName = x.GenderCategory!.Gender!.GenderName,
                CategoryName = x.GenderCategory!.Category!.CategoryName,
                x.SubCategoryName,
                x.Description,
                x.IsActive
            })
            .ToListAsync();

        return Ok(items);
    }

    // GET: api/subcategories/gender-category/{genderCategoryId}
    [HttpGet("gender-category/{genderCategoryId:int}")]
    public async Task<IActionResult> ByGenderCategory(int genderCategoryId)
    {
        var items = await db.CategorySubCategories
            .AsNoTracking()
            .Where(x =>
                x.GenderCategoryId == genderCategoryId &&
                x.IsActive &&
                x.GenderCategory!.IsActive &&
                x.GenderCategory.Gender!.IsActive &&
                x.GenderCategory.Category!.IsActive)
            .OrderBy(x => x.SubCategoryId)
            .Select(x => new
            {
                x.SubCategoryId,
                x.GenderCategoryId,
                x.SubCategoryName,
                x.Description,
                x.IsActive
            })
            .ToListAsync();

        return Ok(items);
    }

    // POST: api/subcategories
    [HttpPost]
    public async Task<IActionResult> Create(SubCategoryRequest r)
    {
        var gcExists = await db.GenderCategories.AnyAsync(x =>
            x.GenderCategoryId == r.GenderCategoryId &&
            x.IsActive &&
            x.Gender!.IsActive &&
            x.Category!.IsActive);

        if (!gcExists)
        {
            return BadRequest(new { message = "Active GenderCategoryId is required" });
        }

        var trimmedName = r.SubCategoryName.Trim();
        var existing = await db.CategorySubCategories.FirstOrDefaultAsync(x =>
            x.GenderCategoryId == r.GenderCategoryId &&
            x.SubCategoryName.ToLower() == trimmedName.ToLower());

        if (existing != null)
        {
            if (existing.IsActive)
            {
                return Conflict(new { message = $"Subcategory '{trimmedName}' already exists for this category." });
            }
            existing.IsActive = true;
            existing.Description = r.Description?.Trim();
            await db.SaveChangesAsync();
            return Ok(new
            {
                existing.SubCategoryId,
                existing.GenderCategoryId,
                existing.SubCategoryName,
                existing.Description,
                existing.IsActive
            });
        }

        var sub = new CategorySubCategory
        {
            GenderCategoryId = r.GenderCategoryId,
            SubCategoryName = trimmedName,
            Description = r.Description?.Trim(),
            IsActive = true
        };

        db.CategorySubCategories.Add(sub);
        await db.SaveChangesAsync();

        return Ok(new
        {
            sub.SubCategoryId,
            sub.GenderCategoryId,
            sub.SubCategoryName,
            sub.Description,
            sub.IsActive
        });
    }

    // PUT: api/subcategories/{id}
    [HttpPut("{id:int}")]
    public async Task<IActionResult> Update(int id, SubCategoryRequest r)
    {
        var sub = await db.CategorySubCategories.FindAsync(id);
        if (sub == null) return NotFound();

        var gcExists = await db.GenderCategories.AnyAsync(x =>
            x.GenderCategoryId == r.GenderCategoryId &&
            x.IsActive &&
            x.Gender!.IsActive &&
            x.Category!.IsActive);

        if (!gcExists)
        {
            return BadRequest(new { message = "Active GenderCategoryId is required" });
        }

        var trimmedName = r.SubCategoryName.Trim();
        var duplicate = await db.CategorySubCategories.AnyAsync(x =>
            x.SubCategoryId != id &&
            x.GenderCategoryId == r.GenderCategoryId &&
            x.SubCategoryName.ToLower() == trimmedName.ToLower() &&
            x.IsActive);

        if (duplicate)
        {
            return Conflict(new { message = $"Subcategory '{trimmedName}' already exists for this category." });
        }

        sub.GenderCategoryId = r.GenderCategoryId;
        sub.SubCategoryName = trimmedName;
        sub.Description = r.Description?.Trim();
        await db.SaveChangesAsync();

        return Ok(new
        {
            sub.SubCategoryId,
            sub.GenderCategoryId,
            sub.SubCategoryName,
            sub.Description,
            sub.IsActive
        });
    }

    // DELETE: api/subcategories/{id}
    [HttpDelete("{id:int}")]
    public async Task<IActionResult> Delete(int id)
    {
        var sub = await db.CategorySubCategories.FindAsync(id);
        if (sub == null) return NotFound();

        sub.IsActive = false;
        await db.SaveChangesAsync();
        return NoContent();
    }
}
