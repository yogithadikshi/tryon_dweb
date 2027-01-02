using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using TryonBackend.Data;

namespace TryonBackend.Controllers;

[ApiController]
[Route("api/subcategories")]
public class SubCategoriesController(ApplicationDbContext db) : ControllerBase
{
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
}
