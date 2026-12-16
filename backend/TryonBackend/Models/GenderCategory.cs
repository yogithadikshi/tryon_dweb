namespace TryonBackend.Models;
public class GenderCategory { public int GenderCategoryId {get;set;} public int GenderId {get;set;} public int CategoryId {get;set;} public bool IsActive {get;set;}=true; public Gender? Gender {get;set;} public Category? Category {get;set;} public ICollection<Product> Products {get;set;}=new List<Product>(); }
