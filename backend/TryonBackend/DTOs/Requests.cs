
using System.ComponentModel.DataAnnotations;

namespace TryonBackend.DTOs;

public record GenderRequest(
    [Required, MaxLength(50)] string GenderName
);

public record CategoryRequest(
    [Required, MaxLength(100)] string CategoryName,
    [MaxLength(250)] string? Description
);

public record GenderCategoryRequest(
    [Range(1, int.MaxValue)] int GenderId,
    [Range(1, int.MaxValue)] int CategoryId
);

public record ProductRequest(
    [Range(1, int.MaxValue)] int GenderCategoryId,
    [Required, MaxLength(200)] string ProductName,
    [Required, MaxLength(100)] string ItemCode,
    [Required, MaxLength(100)] string MetalType,
    string? Description,
    int? SubCategoryId = null
);

// Metal Type Request
public record MetalTypeRequest(
    [Required, MaxLength(100)] string MetalName
);

public record SubCategoryRequest(
    [Range(1, int.MaxValue)] int GenderCategoryId,
    [Required, MaxLength(100)] string SubCategoryName,
    [MaxLength(250)] string? Description = null
);
