
using Microsoft.EntityFrameworkCore;
using TryonBackend.Models;

namespace TryonBackend.Data;

public class ApplicationDbContext(DbContextOptions<ApplicationDbContext> options)
    : DbContext(options)
{
    public DbSet<Gender> Genders => Set<Gender>();
    public DbSet<Category> Categories => Set<Category>();
    public DbSet<GenderCategory> GenderCategories => Set<GenderCategory>();
    public DbSet<CategorySubCategory> CategorySubCategories => Set<CategorySubCategory>();
    public DbSet<Product> Products => Set<Product>();
    public DbSet<ProductImage> ProductImages => Set<ProductImage>();
    public DbSet<MetalType> MetalTypes => Set<MetalType>();

    protected override void OnModelCreating(ModelBuilder b)
    {
        // Gender configuration
        b.Entity<Gender>(e =>
        {
            e.ToTable("Genders");
            e.HasKey(x => x.GenderId);
            e.Property(x => x.GenderName).HasMaxLength(50).IsRequired();
            e.Property(x => x.IsActive).HasDefaultValue(true);
        });

        // Category configuration
        b.Entity<Category>(e =>
        {
            e.ToTable("Categories");
            e.HasKey(x => x.CategoryId);
            e.Property(x => x.CategoryName).HasMaxLength(100).IsRequired();
            e.Property(x => x.Description).HasMaxLength(250);
            e.Property(x => x.IsActive).HasDefaultValue(true);
        });

        // GenderCategory configuration
        b.Entity<GenderCategory>(e =>
        {
            e.ToTable("GenderCategories");
            e.HasKey(x => x.GenderCategoryId);
            e.HasIndex(x => new { x.GenderId, x.CategoryId }).IsUnique();
            e.Property(x => x.IsActive).HasDefaultValue(true);

            e.HasOne(x => x.Gender)
                .WithMany(x => x.GenderCategories)
                .HasForeignKey(x => x.GenderId);

            e.HasOne(x => x.Category)
                .WithMany(x => x.GenderCategories)
                .HasForeignKey(x => x.CategoryId);
        });

        // CategorySubCategory configuration
        b.Entity<CategorySubCategory>(e =>
        {
            e.ToTable("CategorySubCategories");
            e.HasKey(x => x.SubCategoryId);
            e.Property(x => x.SubCategoryName).HasMaxLength(100).IsRequired();
            e.Property(x => x.Description).HasMaxLength(250);
            e.Property(x => x.IsActive).HasDefaultValue(true);

            e.HasOne(x => x.GenderCategory)
                .WithMany(x => x.SubCategories)
                .HasForeignKey(x => x.GenderCategoryId);
        });

        // Product configuration
        b.Entity<Product>(e =>
        {
            e.ToTable("Products");
            e.HasKey(x => x.ProductId);
            e.Property(x => x.ProductName).HasMaxLength(200).IsRequired();
            e.Property(x => x.ItemCode).HasMaxLength(100).IsRequired();
            e.HasIndex(x => x.ItemCode).IsUnique();
            e.Property(x => x.MetalType).HasMaxLength(100).IsRequired();
            e.Property(x => x.IsActive).HasDefaultValue(true);
            e.Property(x => x.CreatedAt).HasDefaultValueSql("GETDATE()");

            e.HasOne(x => x.GenderCategory)
                .WithMany(x => x.Products)
                .HasForeignKey(x => x.GenderCategoryId);

            e.HasOne(x => x.SubCategory)
                .WithMany(x => x.Products)
                .HasForeignKey(x => x.SubCategoryId)
                .IsRequired(false);
        });

        // ProductImage configuration
        b.Entity<ProductImage>(e =>
        {
            e.ToTable("ProductImages");
            e.HasKey(x => x.ImageId);
            e.Property(x => x.ImagePath).HasMaxLength(500).IsRequired();
            e.Property(x => x.IsPrimary).HasDefaultValue(false);
            e.Property(x => x.DisplayOrder).HasDefaultValue(1);
            e.Property(x => x.CreatedAt).HasDefaultValueSql("GETDATE()");

            e.HasOne(x => x.Product)
                .WithMany(x => x.Images)
                .HasForeignKey(x => x.ProductId);
        });

        // MetalTypes configuration
        b.Entity<MetalType>(e =>
        {
            e.ToTable("MetalTypes");
            e.HasKey(x => x.MetalTypeId);
            e.Property(x => x.MetalName)
                .HasMaxLength(100)
                .IsRequired();

            e.HasIndex(x => x.MetalName).IsUnique();

            e.Property(x => x.IsActive).HasDefaultValue(true);
        });
    }
}
