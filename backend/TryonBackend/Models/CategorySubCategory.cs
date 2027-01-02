namespace TryonBackend.Models;

public class CategorySubCategory
{
    public int SubCategoryId { get; set; }
    public int GenderCategoryId { get; set; }
    public string SubCategoryName { get; set; } = "";
    public string? Description { get; set; }
    public bool IsActive { get; set; } = true;

    public GenderCategory? GenderCategory { get; set; }
    public ICollection<Product> Products { get; set; } = new List<Product>();
}
