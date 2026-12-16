using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using TryonBackend.Data;
using TryonBackend.DTOs;
using TryonBackend.Models;

namespace TryonBackend.Controllers;
[ApiController][Route("api/genders")]
public class GendersController(ApplicationDbContext db):ControllerBase {
[HttpGet] public async Task<IActionResult> GetAll()=>Ok(await db.Genders.AsNoTracking().ToListAsync());
[HttpGet("{id:int}")] public async Task<IActionResult> Get(int id){var x=await db.Genders.FindAsync(id);return x==null?NotFound():Ok(x);}
[HttpPost] public async Task<IActionResult> Create(GenderRequest r){var n=r.GenderName.Trim();if(await db.Genders.AnyAsync(x=>x.GenderName==n))return Conflict(new{message="Gender already exists"});var x=new Gender{GenderName=n};db.Genders.Add(x);await db.SaveChangesAsync();return CreatedAtAction(nameof(Get),new{id=x.GenderId},x);}
[HttpPut("{id:int}")] public async Task<IActionResult> Update(int id,GenderRequest r){var x=await db.Genders.FindAsync(id);if(x==null)return NotFound();x.GenderName=r.GenderName.Trim();await db.SaveChangesAsync();return Ok(x);}
[HttpDelete("{id:int}")] public async Task<IActionResult> Delete(int id){var x=await db.Genders.FindAsync(id);if(x==null)return NotFound();x.IsActive=false;await db.SaveChangesAsync();return NoContent();}
[HttpGet("{id:int}/categories")] public async Task<IActionResult> Categories(int id){var q=await db.GenderCategories.Where(x=>x.GenderId==id&&x.IsActive&&x.Gender!.IsActive&&x.Category!.IsActive).Select(x=>new{x.GenderCategoryId,x.CategoryId,CategoryName=x.Category!.CategoryName}).ToListAsync();return Ok(q);}
}
