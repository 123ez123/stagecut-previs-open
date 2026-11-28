"""发布后的只读检查。核对用户正在打开的本机服务，不创建工程、不触发 AI。"""
import argparse
import json
from pathlib import Path
from urllib.error import URLError
from urllib.request import Request, urlopen


def verify(port, project=None, episode=None, expected_count=None):
    root = Path(__file__).resolve().parents[1] / "程序"
    origin = f"http://127.0.0.1:{port}"

    def read(route):
        with urlopen(origin + route, timeout=5) as response:
            return response.read()

    info = json.loads(read("/api/info"))
    if info.get("app") != "stagecut" or info.get("outlineProgress", 0) < 2:
        raise ValueError("该端口运行的后台尚未支持拆镜进度和自动保存")
    if info.get("taskProgress", 0) < 3:
        raise ValueError("该端口运行的后台尚未支持排演批次、小段重试与耗时明细")
    if not info.get("rehearsalPreview"):
        raise ValueError("该端口运行的后台尚未支持查看部分排演镜头")
    # 拆镜状态由页面、样式和编译后的脚本共同呈现，测试目录里的新版通过不代表用户打开的版本正确。
    for route, filename in [("/", "index.html"), ("/app.js", "app.js"), ("/style.css", "style.css")]:
        if read(route) != (root / filename).read_bytes():
            raise ValueError(f"运行中的 {filename} 与本次发布不一致")
    report = f"{origin} 正在提供本版页面、脚本和样式，支持查看部分排演镜头。"
    if project and episode:
        request = Request(origin + "/api/rehearsal-preview",
                          data=json.dumps(dict(project=project, episode=episode)).encode(),
                          headers={"Content-Type": "application/json", "X-Studio-Token": info["token"]})
        with urlopen(request, timeout=20) as response:
            preview = json.load(response)
        # 只数能实际播放且有导演卡来源的镜头，进度中的计数或默认的两秒占位均不能作为验收结果。
        shots = (preview.get("project") or {}).get("shots", [])
        ids = [(s.get("directorCard") or {}).get("id") for s in shots]
        if not ids or ids != preview["available"] or len(set(ids)) != len(ids) or not all(ids):
            raise ValueError("已通过的导演镜号与实际预览时间线不一致")
        if not all(isinstance(s.get("frames"), int) and s["frames"] > 0 for s in shots):
            raise ValueError("预览时间线内有无效的镜头长度")
        missing = preview["missing"]
        if set(ids).intersection(missing) or len(ids) + len(set(missing)) != preview["total"]:
            raise ValueError("预览镜头和待排镜号与导演单总数不符")
        if expected_count is not None and len(shots) != expected_count:
            raise ValueError(f"预计可播放 {expected_count} 镜，实际 {len(shots)} 镜")
        report += f" 作品可播放 {len(shots)} / {preview['total']} 镜。"
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("port", type=int, help="用户实际打开的本机工作台端口")
    parser.add_argument("--project", help="待核验的项目 ID")
    parser.add_argument("--episode", help="待核验的作品 ID")
    parser.add_argument("--expected-count", type=int, help="应当可播放的已排镜数")
    try:
        args = parser.parse_args()
        if bool(args.project) != bool(args.episode) or (args.expected_count is not None and not args.episode):
            parser.error("核验具体作品时请同时提供 --project 和 --episode")
        print(verify(args.port, args.project, args.episode, args.expected_count))
    except (OSError, ValueError, URLError) as error:
        raise SystemExit(f"运行版本核对失败：{error}") from None
