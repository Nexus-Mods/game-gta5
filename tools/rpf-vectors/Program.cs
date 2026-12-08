// Writes test vectors for src/rpf from CodeWalker.Core and .NET, using synthetic tables only (no game data).
// usage: dotnet run --project tools/rpf-vectors -- <outDir>
// Needs CodeWalker cloned next to the repo (see rpf-vectors.csproj).
using System.IO.Compression;
using System.Text.Json;
using CodeWalker.GameFiles;

var outDir = args[0];
Directory.CreateDirectory(outDir);

static string Hex(byte[] bytes) => Convert.ToHexString(bytes).ToLowerInvariant();

// synthetic tables, mirrored by src/rpf/testing/syntheticKeys.ts
static uint Mix(uint value)
{
    value ^= value >> 16;
    value *= 0x7FEB352D;
    value ^= value >> 15;
    value *= 0x846CA68B;
    value ^= value >> 16;
    return value;
}
var lut = new byte[256];
for (var i = 0; i < 256; i++) lut[i] = (byte)Mix((uint)i + 0x1000);
var tables = new uint[17][][];
for (var round = 0; round < 17; round++)
{
    tables[round] = new uint[16][];
    for (var t = 0; t < 16; t++)
    {
        tables[round][t] = new uint[256];
        for (var b = 0; b < 256; b++) tables[round][t][b] = Mix((uint)((round << 16) | (t << 8) | b));
    }
}
var ngKeys = new byte[101][];
for (var k = 0; k < 101; k++)
{
    ngKeys[k] = new byte[272];
    for (var i = 0; i < 272; i += 4) BitConverter.GetBytes(Mix((uint)(0x20000 + k * 272 + i))).CopyTo(ngKeys[k], i);
}
GTA5Keys.PC_LUT = lut;
GTA5Keys.PC_NG_DECRYPT_TABLES = tables;
GTA5Keys.PC_NG_KEYS = ngKeys;
GTA5Hash.LUT = lut;

var plain = new byte[16 * 5 + 7];
for (var i = 0; i < plain.Length; i++) plain[i] = (byte)Mix((uint)(0x30000 + i));

var vectors = new
{
    random = new[] { 0, 1, 42, -42, int.MaxValue, int.MinValue, 123456789 }.Select(seed =>
    {
        var bytes = new byte[64];
        new Random(seed).NextBytes(bytes);
        return new { seed, bytes = Hex(bytes) };
    }),
    jenkins = new[] { "", "a", "update.rpf", "The quick brown fox" }.Select(text =>
        new { text, hash = JenkHash.GenHash(System.Text.Encoding.ASCII.GetBytes(text)) }),
    nameHash = new[] { "", "update.rpf", "dlc.rpf", "x64a.rpf", "Some Name 01.rpf" }.Select(name =>
        new { name, hash = GTA5Hash.CalculateHash(name) }),
    ngKeyIndex = new[] { ("update.rpf", 3122239488u), ("dlc.rpf", 31539712u), ("x64a.rpf", 1u) }.Select(v =>
        new { name = v.Item1, length = v.Item2, key = Hex(GTACrypto.GetNGKey(v.Item1, v.Item2)) }),
    ngDecrypt = new[] { 0, 17, 100 }.Select(keyIndex =>
        new { keyIndex, input = Hex(plain), output = Hex(GTACrypto.DecryptNG(plain, ngKeys[keyIndex])) }),
};
File.WriteAllText(Path.Combine(outDir, "vectors.json"),
    JsonSerializer.Serialize(vectors, new JsonSerializerOptions { WriteIndented = true }));

// An OPEN archive written by CodeWalker: nested archive, compressed and stored binaries, a resource.
var fixturePath = Path.Combine(outDir, "codewalker-open.rpf");
File.Delete(fixturePath);
var root = RpfFile.CreateNew(outDir, "codewalker-open.rpf", RpfEncryption.OPEN);
var common = RpfFile.CreateDirectory(root.Root, "common");
var data = RpfFile.CreateDirectory(common, "data");
RpfFile.CreateFile(data, "dlclist.xml", System.Text.Encoding.UTF8.GetBytes("<SMandatoryPacksData><Paths><Item>dlcpacks:/a/</Item></Paths></SMandatoryPacksData>"));
RpfFile.CreateFile(data, "big.meta", Enumerable.Range(0, 20000).Select(i => (byte)(i % 7 + 'a')).ToArray());
RpfFile.CreateFile(root.Root, "zeta.txt", System.Text.Encoding.UTF8.GetBytes("last"));
RpfFile.CreateFile(root.Root, "Alpha.txt", System.Text.Encoding.UTF8.GetBytes("first"));
var x64 = RpfFile.CreateDirectory(root.Root, "x64");
var nested = RpfFile.CreateNew(x64, "nested.rpf", RpfEncryption.OPEN);
RpfFile.CreateFile(nested.Root, "inner.txt", System.Text.Encoding.UTF8.GetBytes("inside nested"));

// minimal RSC7 resource: header (magic, version, system flags, graphics flags) + raw deflate payload
var payload = Enumerable.Range(0, 3000).Select(i => (byte)(i * 31)).ToArray();
using var deflated = new MemoryStream();
using (var deflate = new DeflateStream(deflated, CompressionLevel.Optimal, true)) deflate.Write(payload);
var resource = new List<byte>();
resource.AddRange(BitConverter.GetBytes(0x37435352u));
resource.AddRange(BitConverter.GetBytes(13u));
resource.AddRange(BitConverter.GetBytes(0x90000001u));
resource.AddRange(BitConverter.GetBytes(0x40000000u));
resource.AddRange(deflated.ToArray());
RpfFile.CreateFile(x64, "thing.ytd", resource.ToArray());

File.WriteAllText(Path.Combine(outDir, "codewalker-open.json"), JsonSerializer.Serialize(new
{
    files = new Dictionary<string, string>
    {
        ["common/data/dlclist.xml"] = Hex(System.Text.Encoding.UTF8.GetBytes("<SMandatoryPacksData><Paths><Item>dlcpacks:/a/</Item></Paths></SMandatoryPacksData>")),
        ["zeta.txt"] = Hex(System.Text.Encoding.UTF8.GetBytes("last")),
        ["Alpha.txt"] = Hex(System.Text.Encoding.UTF8.GetBytes("first")),
        ["x64/nested.rpf/inner.txt"] = Hex(System.Text.Encoding.UTF8.GetBytes("inside nested")),
    },
    bigMetaLength = 20000,
    resource = new { path = "x64/thing.ytd", payload = Hex(payload), systemFlags = 0x90000001u, graphicsFlags = 0x40000000u },
}, new JsonSerializerOptions { WriteIndented = true }));
Console.WriteLine($"wrote {outDir}");
