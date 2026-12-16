# TryonBackend – backend only
ASP.NET Core Web API (.NET 11) for the existing SQL Server database `tryon`. No frontend is included.

## Configure credentials securely
From this project directory run:
```powershell
dotnet user-secrets init
dotnet user-secrets set "ConnectionStrings:DefaultConnection" 'Server=app.dikshitech.com;Database=tryon;User Id=YOUR_SQL_LOGIN;Password=YOUR_NEW_PASSWORD;Encrypt=True;TrustServerCertificate=True;'
```
Replace placeholders locally. Rotate the SQL password previously exposed in chat. Never share `dotnet user-secrets list` output.

## Run
```powershell
dotnet restore
dotnet build
dotnet run
```
Open `/swagger` at the local URL printed by `dotnet run`.

## API modules
`/api/genders`, `/api/categories`, `/api/gender-categories`, `/api/products`, `/api/products/{productId}/images`.
Products support `?genderId=2&categoryId=1`. DELETE for genders/categories/mappings/products deactivates records. Image DELETE removes the file and DB row.

The backend maps to existing tables and does not run migrations or create tables. Confirm the live SQL schema matches the provided column names/types. Database connectivity is not verified by generating this project. Image upload accepts JPG/JPEG/PNG/WebP up to 5 MB each.
