namespace TryonBackend.Models;
public class Gender { public int GenderId {get;set;} public string GenderName {get;set;}=""; public bool IsActive {get;set;}=true; public ICollection<GenderCategory> GenderCategories {get;set;}=new List<GenderCategory>(); }
