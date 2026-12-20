FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src
COPY global.json Directory.Build.props Directory.Packages.props NuGet.config InkSnow.sln ./
COPY src/InkSnow.Shared/ src/InkSnow.Shared/
COPY src/InkSnow.Server/ src/InkSnow.Server/
RUN dotnet restore src/InkSnow.Server/InkSnow.Server.csproj
RUN dotnet publish src/InkSnow.Server/InkSnow.Server.csproj -c Release -o /app/publish --no-restore

FROM mcr.microsoft.com/dotnet/aspnet:10.0 AS runtime
WORKDIR /app
COPY --from=build /app/publish ./
COPY data/compiled/ ./data/compiled/
ENV ASPNETCORE_URLS=http://+:3001
ENV UDP_PORT=7777
ENV INKSNOW_DATA_DIR=/app/data/compiled
EXPOSE 3001/tcp 7777/udp
ENTRYPOINT ["dotnet", "InkSnow.Server.dll"]
