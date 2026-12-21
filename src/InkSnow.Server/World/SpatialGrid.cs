namespace InkSnow.Server.World;

public sealed class SpatialGrid<T> where T : class
{
    private readonly double _cellSize;
    private readonly Dictionary<(int Cx, int Cz), List<T>> _cells = new();
    private readonly Dictionary<string, (int Cx, int Cz, T Item)> _items = new(StringComparer.Ordinal);

    public SpatialGrid(double cellSize = 40.0)
    {
        _cellSize = System.Math.Max(4.0, cellSize);
    }

    private (int Cx, int Cz) ToCell(double x, double z) =>
        ((int)System.Math.Floor(x / _cellSize), (int)System.Math.Floor(z / _cellSize));

    public void Update(string id, T item, double x, double z)
    {
        var nextCell = ToCell(x, z);
        if (_items.TryGetValue(id, out var prev))
        {
            if (prev.Cx == nextCell.Cx && prev.Cz == nextCell.Cz) return;
            if (_cells.TryGetValue((prev.Cx, prev.Cz), out var oldList))
            {
                oldList.Remove(prev.Item);
                if (oldList.Count == 0) _cells.Remove((prev.Cx, prev.Cz));
            }
        }
        if (!_cells.TryGetValue(nextCell, out var list))
        {
            list = [];
            _cells[nextCell] = list;
        }
        list.Add(item);
        _items[id] = (nextCell.Cx, nextCell.Cz, item);
    }

    public void Remove(string id)
    {
        if (!_items.Remove(id, out var prev)) return;
        if (_cells.TryGetValue((prev.Cx, prev.Cz), out var list))
        {
            list.Remove(prev.Item);
            if (list.Count == 0) _cells.Remove((prev.Cx, prev.Cz));
        }
    }

    public void QueryRadius(double x, double z, double radius, List<T> result)
    {
        result.Clear();
        var minCx = (int)System.Math.Floor((x - radius) / _cellSize);
        var maxCx = (int)System.Math.Floor((x + radius) / _cellSize);
        var minCz = (int)System.Math.Floor((z - radius) / _cellSize);
        var maxCz = (int)System.Math.Floor((z + radius) / _cellSize);
        for (int cz = minCz; cz <= maxCz; cz++)
        {
            for (int cx = minCx; cx <= maxCx; cx++)
            {
                if (_cells.TryGetValue((cx, cz), out var list))
                {
                    for (int i = 0; i < list.Count; i++) result.Add(list[i]);
                }
            }
        }
    }

    public List<T> QueryRadius(double x, double z, double radius)
    {
        var result = new List<T>();
        QueryRadius(x, z, radius, result);
        return result;
    }

    public void Clear()
    {
        _cells.Clear();
        _items.Clear();
    }
}
