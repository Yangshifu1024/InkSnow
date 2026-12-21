using System.IO.Compression;

namespace InkSnow.Shared.MapPaint;

public static class GridCodec
{
    public static string Encode(byte[] raw)
    {
        using var ms = new MemoryStream();
        using (var gz = new GZipStream(ms, CompressionLevel.SmallestSize, leaveOpen: true))
        {
            gz.Write(raw, 0, raw.Length);
        }
        return Convert.ToBase64String(ms.ToArray());
    }

    public static byte[] Decode(string base64, int expectedLength)
    {
        var compressed = Convert.FromBase64String(base64);
        using var input = new MemoryStream(compressed);
        using var gz = new GZipStream(input, CompressionMode.Decompress);
        var result = new byte[expectedLength];
        int offset = 0;
        while (offset < expectedLength)
        {
            int read = gz.Read(result, offset, expectedLength - offset);
            if (read == 0)
                throw new InvalidDataException($"Decoded grid truncated: got {offset} bytes, expected {expectedLength}.");
            offset += read;
        }
        Span<byte> extra = stackalloc byte[1];
        if (gz.Read(extra) != 0)
            throw new InvalidDataException($"Decoded grid exceeds expected length {expectedLength}.");
        return result;
    }
}
