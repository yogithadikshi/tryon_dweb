namespace TryonBackend.Models;
public class Category { public int CategoryId {get;set;} public string CategoryName {get;set;}=""; public string? Description {get;set;} public bool IsActive {get;set;}=true; public ICollection<GenderCategory> GenderCategories {get;set;}=new List<GenderCategory>(); }
