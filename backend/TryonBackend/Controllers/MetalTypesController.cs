
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using TryonBackend.Data;
using TryonBackend.Models;
using TryonBackend.DTOs;

namespace TryonBackend.Controllers;

[ApiController]
[Route("api/metal-types")]
public class MetalTypesController(ApplicationDbContext db) : ControllerBase
{
    // GET: api/metal-types
    [HttpGet]
    public async Task<IActionResult> All()
    {
        var data = await db.MetalTypes
            .Where(x => x.IsActive)
            .OrderBy(x => x.MetalTypeId)
            .Select(x => new
            {
                x.MetalTypeId,
                x.MetalName,
                x.IsActive
            })
            .AsNoTracking()
            .ToListAsync();

        return Ok(new
        {
            success = true,
            message = "Metal types fetched successfully",
            data
        });
    }

    // GET: api/metal-types/{id}
    [HttpGet("{id:int}")]
    public async Task<IActionResult> Get(int id)
    {
        var metalType = await db.MetalTypes
            .Where(x => x.MetalTypeId == id && x.IsActive)
            .Select(x => new
            {
                x.MetalTypeId,
                x.MetalName,
                x.IsActive
            })
            .AsNoTracking()
            .FirstOrDefaultAsync();

        if (metalType == null)
        {
            return NotFound(new
            {
                message = "Metal type not found"
            });
        }

        return Ok(metalType);
    }

    // POST: api/metal-types
    [HttpPost]
    public async Task<IActionResult> Create(MetalTypeRequest r)
    {
        if (string.IsNullOrWhiteSpace(r.MetalName))
        {
            return BadRequest(new
            {
                message = "Metal name is required"
            });
        }

        var metalName = r.MetalName.Trim();

        if (await db.MetalTypes.AnyAsync(
            x => x.MetalName == metalName))
        {
            return Conflict(new
            {
                message = "Metal type already exists"
            });
        }

        var metalType = new MetalType
        {
            MetalName = metalName,
            IsActive = true
        };

        db.MetalTypes.Add(metalType);
        await db.SaveChangesAsync();

        return CreatedAtAction(
            nameof(Get),
            new { id = metalType.MetalTypeId },
            new
            {
                message = "Metal type created successfully",
                metalType.MetalTypeId,
                metalType.MetalName,
                metalType.IsActive
            });
    }

    // PUT: api/metal-types/{id}
    [HttpPut("{id:int}")]
    public async Task<IActionResult> Update(int id, MetalTypeRequest r)
    {
        var metalType = await db.MetalTypes.FindAsync(id);

        if (metalType == null)
        {
            return NotFound(new
            {
                message = "Metal type not found"
            });
        }

        if (!metalType.IsActive)
        {
            return BadRequest(new
            {
                message = "Inactive metal type cannot be updated"
            });
        }

        if (string.IsNullOrWhiteSpace(r.MetalName))
        {
            return BadRequest(new
            {
                message = "Metal name is required"
            });
        }

        var metalName = r.MetalName.Trim();

        if (await db.MetalTypes.AnyAsync(
            x => x.MetalTypeId != id &&
                 x.MetalName == metalName))
        {
            return Conflict(new
            {
                message = "Metal type already exists"
            });
        }

        metalType.MetalName = metalName;

        await db.SaveChangesAsync();

        return Ok(new
        {
            message = "Metal type updated successfully",
            metalType.MetalTypeId,
            metalType.MetalName,
            metalType.IsActive
        });
    }

    // DELETE: api/metal-types/{id}
    [HttpDelete("{id:int}")]
    public async Task<IActionResult> Delete(int id)
    {
        var metalType = await db.MetalTypes.FindAsync(id);

        if (metalType == null)
        {
            return NotFound(new
            {
                message = "Metal type not found"
            });
        }

        if (!metalType.IsActive)
        {
            return BadRequest(new
            {
                message = "Metal type is already inactive"
            });
        }

        metalType.IsActive = false;

        await db.SaveChangesAsync();

        return NoContent();
    }
}
