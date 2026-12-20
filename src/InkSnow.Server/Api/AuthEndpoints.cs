using System.Text.RegularExpressions;
using InkSnow.Server.Auth;
using InkSnow.Server.Persistence;
using InkSnow.Server.World;
using InkSnow.Shared.Data;
using InkSnow.Shared.Domain;

namespace InkSnow.Server.Api;

public sealed record AuthCredentialsRequest(string? Username, string? Password);
public sealed record CreateCharRequest(string? Name, string? Sect, string? Gender);

public static class AuthEndpoints
{
    private static readonly Regex UsernameRe = new(@"^[a-zA-Z0-9_\u4e00-\u9fa5]{3,16}$", RegexOptions.Compiled);
    private static readonly Regex CharNameRe = new(@"^[\w\u4e00-\u9fa5]{2,10}$", RegexOptions.Compiled);

    public static void MapAuthEndpoints(
        this WebApplication app,
        GameRepository repo,
        SessionRegistry sessions,
        SlidingWindowRateLimiter limiter,
        string jwtSecret)
    {
        bool Allow(HttpContext ctx, string scope)
        {
            var ip = ctx.Connection.RemoteIpAddress?.ToString() ?? "unknown";
            var hit = limiter.Consume($"auth:{scope}:{ip}", 300, 60_000);
            if (!hit.Allowed)
            {
                ctx.Response.StatusCode = 429;
                return false;
            }
            return true;
        }

        JwtClaims? Authenticate(HttpContext ctx)
        {
            var header = ctx.Request.Headers.Authorization.ToString();
            var token = header.StartsWith("Bearer ", StringComparison.OrdinalIgnoreCase)
                ? header[7..].Trim()
                : "";
            return string.IsNullOrEmpty(token) ? null : JwtHelper.VerifyToken(token, jwtSecret);
        }

        app.MapPost("/api/auth/register", (HttpContext ctx, AuthCredentialsRequest body) =>
        {
            if (!Allow(ctx, "register")) return Results.Json(new { error = "请求过于频繁，请稍后再试" }, statusCode: 429);
            var username = (body.Username ?? "").Trim();
            var password = body.Password ?? "";
            if (!UsernameRe.IsMatch(username))
                return Results.BadRequest(new { error = "用户名须为 3–16 位字母、数字、下划线或中文" });
            if (password.Length < 6 || password.Length > 64)
                return Results.BadRequest(new { error = "密码长度须为 6–64 位" });
            if (repo.FindAccountByUsername(username) is not null)
                return Results.Conflict(new { error = "该用户名已注册" });

            var (hash, salt) = PasswordHasher.HashPassword(password);
            var acc = repo.CreateAccount(username, hash, salt);
            var token = JwtHelper.SignToken(new JwtClaims(acc.Id, acc.Username), jwtSecret);
            return Results.Created($"/api/accounts/{acc.Id}", new
            {
                token,
                account = new AccountDto { Id = acc.Id, Username = acc.Username, CreatedAt = acc.CreatedAt },
            });
        });

        app.MapPost("/api/auth/login", (HttpContext ctx, AuthCredentialsRequest body) =>
        {
            if (!Allow(ctx, "login")) return Results.Json(new { error = "请求过于频繁，请稍后再试" }, statusCode: 429);
            var username = (body.Username ?? "").Trim();
            var password = body.Password ?? "";
            var acc = repo.FindAccountByUsername(username);
            if (acc is null || !PasswordHasher.VerifyPassword(password, acc.PasswordHash, acc.Salt))
                return Results.Json(new { error = "用户名或密码错误" }, statusCode: 401);

            var token = JwtHelper.SignToken(new JwtClaims(acc.Id, acc.Username), jwtSecret);
            return Results.Ok(new
            {
                token,
                account = new AccountDto { Id = acc.Id, Username = acc.Username, CreatedAt = acc.CreatedAt },
            });
        });

        app.MapGet("/api/characters", (HttpContext ctx) =>
        {
            var claims = Authenticate(ctx);
            if (claims is null) return Results.Json(new { error = "登录凭证无效或已过期" }, statusCode: 401);
            var chars = repo.ListCharactersByAccount(claims.AccountId);
            return Results.Ok(new { characters = chars });
        });

        app.MapPost("/api/characters", (HttpContext ctx, CreateCharRequest body) =>
        {
            var claims = Authenticate(ctx);
            if (claims is null) return Results.Json(new { error = "登录凭证无效或已过期" }, statusCode: 401);
            var name = (body.Name ?? "").Trim();
            var sect = string.IsNullOrWhiteSpace(body.Sect) ? "blade" : body.Sect!;
            var gender = string.IsNullOrWhiteSpace(body.Gender) ? "male" : body.Gender!;
            if (!CharNameRe.IsMatch(name))
                return Results.BadRequest(new { error = "角色名须为 2–10 位汉字、字母或数字" });
            if (!GameDataCatalog.Shared.AllSectIds.Contains(sect))
                return Results.BadRequest(new { error = "无效的门派选择" });
            if (gender is not ("male" or "female"))
                return Results.BadRequest(new { error = "无效的性别选择" });
            try
            {
                var created = repo.CreateCharacter(claims.AccountId, name, sect, gender);
                return Results.Created($"/api/characters/{created.Id}", new { character = created });
            }
            catch (Exception ex)
            {
                return Results.BadRequest(new { error = ex.Message });
            }
        });

        app.MapDelete("/api/characters/{id}", async (HttpContext ctx, string id) =>
        {
            var claims = Authenticate(ctx);
            if (claims is null) return Results.Json(new { error = "登录凭证无效或已过期" }, statusCode: 401);
            await sessions.KickCharacterAsync(id, "角色已被删除");
            var deleted = repo.DeleteCharacter(claims.AccountId, id);
            return deleted ? Results.Ok(new { ok = true }) : Results.NotFound(new { error = "角色不存在或无权操作" });
        });
    }
}
