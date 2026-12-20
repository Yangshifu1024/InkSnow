using System.Collections.Concurrent;
using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using Microsoft.IdentityModel.Tokens;

namespace InkSnow.Server.Auth;

public sealed record JwtClaims(string AccountId, string Username);

public static class PasswordHasher
{
    private const int SaltBytes = 16;
    private const int KeyBytes = 32;
    private const int Iterations = 100_000;

    public static (string Hash, string Salt) HashPassword(string password)
    {
        var salt = RandomNumberGenerator.GetBytes(SaltBytes);
        var hash = Rfc2898DeriveBytes.Pbkdf2(password, salt, Iterations, HashAlgorithmName.SHA256, KeyBytes);
        return (Convert.ToHexStringLower(hash), Convert.ToHexStringLower(salt));
    }

    public static bool VerifyPassword(string password, string storedHash, string storedSalt)
    {
        try
        {
            var salt = Convert.FromHexString(storedSalt);
            var expected = Convert.FromHexString(storedHash);
            var actual = Rfc2898DeriveBytes.Pbkdf2(password, salt, Iterations, HashAlgorithmName.SHA256, expected.Length);
            return CryptographicOperations.FixedTimeEquals(actual, expected);
        }
        catch
        {
            return false;
        }
    }
}

public static class JwtHelper
{
    public static string SignToken(JwtClaims claims, string secret, int expireDays = 14)
    {
        var key = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(PadSecret(secret)));
        var creds = new SigningCredentials(key, SecurityAlgorithms.HmacSha256);
        var token = new JwtSecurityToken(
            claims:
            [
                new Claim("accountId", claims.AccountId),
                new Claim("username", claims.Username),
            ],
            expires: DateTime.UtcNow.AddDays(expireDays),
            signingCredentials: creds);
        return new JwtSecurityTokenHandler().WriteToken(token);
    }

    public static JwtClaims? VerifyToken(string token, string secret)
    {
        try
        {
            var handler = new JwtSecurityTokenHandler();
            var principal = handler.ValidateToken(token, new TokenValidationParameters
            {
                ValidateIssuer = false,
                ValidateAudience = false,
                ValidateLifetime = true,
                ValidateIssuerSigningKey = true,
                IssuerSigningKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(PadSecret(secret))),
                ClockSkew = TimeSpan.FromMinutes(2),
            }, out _);
            var accountId = principal.FindFirst("accountId")?.Value;
            var username = principal.FindFirst("username")?.Value;
            if (string.IsNullOrEmpty(accountId) || string.IsNullOrEmpty(username)) return null;
            return new JwtClaims(accountId, username);
        }
        catch
        {
            return null;
        }
    }

    private static string PadSecret(string secret) =>
        secret.Length >= 32 ? secret : secret.PadRight(32, '_');
}

public sealed class SlidingWindowRateLimiter
{
    private readonly ConcurrentDictionary<string, Queue<long>> _buckets = new();

    public (bool Allowed, long RetryAfterMs) Consume(string key, int maxRequests, long windowMs)
    {
        var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        var q = _buckets.GetOrAdd(key, _ => new Queue<long>());
        lock (q)
        {
            while (q.Count > 0 && now - q.Peek() >= windowMs) q.Dequeue();
            if (q.Count >= maxRequests)
            {
                var retry = System.Math.Max(1, windowMs - (now - q.Peek()));
                return (false, retry);
            }
            q.Enqueue(now);
            return (true, 0);
        }
    }
}
