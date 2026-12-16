namespace TryonBackend.Models;
public class ProductImage { public int ImageId {get;set;} public int ProductId {get;set;} public string ImagePath {get;set;}=""; public bool IsPrimary {get;set;} public int DisplayOrder {get;set;}=1; public DateTime CreatedAt {get;set;} public Product? Product {get;set;} }
