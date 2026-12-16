using Microsoft.AspNetCore.Mvc;using Microsoft.EntityFrameworkCore;using TryonBackend.Data;using TryonBackend.DTOs;using TryonBackend.Models;
namespace TryonBackend.Controllers;
[ApiController][Route("api/gender-categories")]
public class GenderCategoriesController(ApplicationDbContext db):ControllerBase {
[HttpGet] public async Task<IActionResult> All()=>Ok(await db.GenderCategories.Include(x=>x.Gender).Include(x=>x.Category).Select(x=>new{x.GenderCategoryId,x.GenderId,GenderName=x.Gender!.GenderName,x.CategoryId,CategoryName=x.Category!.CategoryName,x.IsActive}).ToListAsync());
[HttpPost] public async Task<IActionResult> Create(GenderCategoryRequest r){if(!await db.Genders.AnyAsync(x=>x.GenderId==r.GenderId&&x.IsActive)||!await db.Categories.AnyAsync(x=>x.CategoryId==r.CategoryId&&x.IsActive))return BadRequest(new{message="Active GenderId and CategoryId are required"});var x=await db.GenderCategories.FirstOrDefaultAsync(x=>x.GenderId==r.GenderId&&x.CategoryId==r.CategoryId);if(x!=null){if(x.IsActive)return Conflict(new{message="Mapping already exists"});x.IsActive=true;}else{ x=new GenderCategory{GenderId=r.GenderId,CategoryId=r.CategoryId};db.GenderCategories.Add(x);}await db.SaveChangesAsync();return Ok(x);}
[HttpDelete("{id:int}")] public async Task<IActionResult> Delete(int id){var x=await db.GenderCategories.FindAsync(id);if(x==null)return NotFound();x.IsActive=false;await db.SaveChangesAsync();return NoContent();}
}
