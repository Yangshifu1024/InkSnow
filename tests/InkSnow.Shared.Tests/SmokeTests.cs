using Xunit;
using InkSnow.Shared;

namespace InkSnow.Shared.Tests;

public class SmokeTests
{
    [Fact]
    public void GameTitle_MatchesSpec()
    {
        Assert.Equal("墨雪江湖", InkSnowInfo.GameTitle);
    }
}
