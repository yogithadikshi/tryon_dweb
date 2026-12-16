using Microsoft.AspNetCore.Mvc;using Microsoft.EntityFrameworkCore;using TryonBackend.Data;using TryonBackend.DTOs;using TryonBackend.Models;
namespace TryonBackend.Controllers;
[ApiController][Route("api/categories")]
public class CategoriesController(ApplicationDbContext db):ControllerBase {
[HttpGet] public async Task<IActionResult> All()=>Ok(await db.Categories.Where(x=>x.IsActive).ToListAsync());
[HttpGet("{id:int}")] public async Task<IActionResult> Get(int id){var x=await db.Categories.FindAsync(id);return x==null?NotFound():Ok(x);}
[HttpPost] public async Task<IActionResult> Create(CategoryRequest r){var n=r.CategoryName.Trim();if(await db.Categories.AnyAsync(x=>x.CategoryName==n))return Conflict(new{message="Category already exists"});var x=new Category{CategoryName=n,Description=r.Description};db.Categories.Add(x);await db.SaveChangesAsync();return CreatedAtAction(nameof(Get),new{id=x.CategoryId},x);}
[HttpPut("{id:int}")] public async Task<IActionResult> Update(int id,CategoryRequest r){var x=await db.Categories.FindAsync(id);if(x==null)return NotFound();x.CategoryName=r.CategoryName.Trim();x.Description=r.Description;await db.SaveChangesAsync();return Ok(x);}
[HttpDelete("{id:int}")] public async Task<IActionResult> Delete(int id){var x=await db.Categories.FindAsync(id);if(x==null)return NotFound();x.IsActive=false;await db.SaveChangesAsync();return NoContent();}
}
