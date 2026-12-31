"""在离线语音环境生成固定声纹、法官旁白，可选重配一局已归档录像。"""
import argparse
from contextlib import contextmanager
import json
import os
from pathlib import Path
import re
import sys
from tempfile import TemporaryDirectory

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import tts_daemon as tts

JUDGE_DIR = tts.ROOT / "web/assets/audio"


def read_json(path):
    if path.is_symlink():
        raise ValueError("禁止读取链接：" + path.name)
    return json.loads(path.read_text("utf8"))


def write_json(path, value, pretty=False):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2 if pretty else None,
                               separators=None if pretty else (",", ":")) + "\n", encoding="utf8")


def publish(files, work):
    """同卷备份旧文件，全部合成成功后再替换。写入出错则恢复已替换的文件。"""
    backups = {}
    try:
        for src, dest in files:
            if dest.is_symlink():
                raise ValueError("禁止替换链接：" + dest.name)
            old = None
            if dest.exists():
                old = work / f"old-{len(backups)}"
                os.link(dest, old)
            os.replace(src, dest)
            backups[dest] = old
    except BaseException:
        for dest, old in reversed(list(backups.items())):
            if old:
                os.replace(old, dest)
            else:
                dest.unlink()
        raise


@contextmanager
def staging(parent, game):
    # 使用与在线服务完全相同的文件名校验和写入接口，临时根只在本进程生效。
    previous = os.environ.get("WEREWOLF_REPLAY_ROOT")
    with TemporaryDirectory(dir=parent) as tmp:
        work = Path(tmp) / game / "audio"
        work.mkdir(parents=True)
        os.environ["WEREWOLF_REPLAY_ROOT"] = tmp
        try:
            yield work
        finally:
            if previous is None:
                del os.environ["WEREWOLF_REPLAY_ROOT"]
            else:
                os.environ["WEREWOLF_REPLAY_ROOT"] = previous


def design(model, item, instruction, pace=False):
    import numpy as np
    text = item["ref_text"]
    count = len(re.findall(r"[一-龥]", text))
    low, target, high = (3.2, 3.8, 4.3) if item["role"] == "judge" else (3.4, 4.1, 4.6)
    closest = None
    slowest_valid = None
    tries = 5 if pace else 10
    for _ in range(tries):
        result = next(model.generate(text=text, instruct=instruction,
                                     use_zero_spk_emb=True, lang_code="zh", raw_text=True, trim_silence=False))
        try:
            samples = tts.trimmed_samples(result)
        except RuntimeError:
            continue
        # 有断层或在强发声处戛然而止的候选不参与语速比较。
        peak = np.max(np.abs(samples))
        if (np.max(np.abs(samples[-round(.012 * tts.RATE):])) > peak * .08
                or len(tts.compress_silence(samples)) != len(samples)):
            continue
        cps = count * tts.RATE / len(samples)
        if low <= cps <= high:
            return samples * (.85 / peak)
        if closest is None or abs(cps - target) < abs(closest - target):
            closest = cps
        if slowest_valid is None or cps < slowest_valid[0]:
            slowest_valid = (cps, samples)
    # 实机生成时，若模型原生采样均偏快，对最从容的完整候选做保音高柔化调速并修整拉长的气口后复验。
    if pace and slowest_valid is not None and slowest_valid[0] > high:
        cps, samples = slowest_valid
        factor = max(0.68, min(0.95, target / cps))
        paced = tts.compress_silence(tts.stretch_tempo(samples, factor))
        peak = np.max(np.abs(paced))
        new_cps = count * tts.RATE / len(paced)
        if (low <= new_cps <= high and peak > 0
                and np.max(np.abs(paced[-round(.012 * tts.RATE):])) <= peak * .08):
            return paced * (.85 / peak)
        closest = new_cps
    # 最接近中位的完整候选仍在区间外时，仅报告偏差，禁止发布。
    detail = f"（最接近目标的语速为 {closest:.2f} 字/秒）" if closest is not None else ""
    raise RuntimeError("声纹候选未通过质检：" + item["id"] + detail)


def prepare_anchors(model, rebuild, work):
    import soundfile as sf
    from mlx_audio.tts.models.bailingmm.bailingmm import ming3_instruction
    files = []
    for item in tts.voice_manifest():
        name = item["file"]
        dest = tts.VOICE_DIR / name
        if not rebuild and dest.is_file() and not dest.is_symlink():
            os.link(dest, work / name)
            continue
        print("设计声纹", item["id"], flush=True)
        samples = design(model, item, ming3_instruction(style=item["style"], speed="慢速"), pace=True)
        sf.write(work / name, samples, tts.RATE, subtype="PCM_16")
        files.append((work / name, dest))
    return files


def build(model, rebuild, judge_only=False):
    import mlx.core as mx
    judge = tts.ROSTER["judgeVoice"]
    manifest = JUDGE_DIR / "judge-manifest.json"
    clips = read_json(manifest)
    if len(clips) != 13 or len({c["file"] for c in clips}) != 13:
        raise ValueError("法官旁白清单不完整")
    with staging(JUDGE_DIR if judge_only else tts.VOICE_DIR, "judge") as work:
        if judge_only:
            files = []
            rate = getattr(model, "sample_rate", tts.RATE)
            tts.load_references(tts.VOICE_DIR, mx.array, target_rate=rate)
            if judge not in tts.REFERENCES:
                raise RuntimeError("缺少法官声纹 ref-judge.wav")
        else:
            files = prepare_anchors(model, rebuild, work)
            tts.load_references(work, mx.array)
            if tts.REFERENCES.keys() != tts.VOICES:
                raise RuntimeError("声纹锚点未全部就绪")
        for i, clip in enumerate(clips, 1):
            name = clip["file"]
            if not re.fullmatch(r"judge-[a-z-]+\.wav", name) or clip["voice"] != judge:
                raise ValueError("法官旁白配置无效")
            print("生成旁白", name, flush=True)
            file = f"{i}-0.wav"
            audio = tts.synthesize(model, gameId="judge", file=file, text=clip["text"], voice=judge)
            clip.update(duration=audio["duration"], sampleRate=audio["sampleRate"], model=audio.get("model", tts.MODEL))
            files.append((work / file, JUDGE_DIR / name))
        write_json(work / manifest.name, clips, pretty=True)
        publish([*files, (work / manifest.name, manifest)], work)


def replay_jobs(tracks, game):
    """两轨共享公开原声，私密夜行只从导演轨读取，复盘和密谋按本局洗牌后的席位选声。"""
    jobs = {}
    prefix = f"/voice/{game}/"

    def add(target, pattern, **request):
        url = target["audio"]
        file = url.removeprefix(prefix)
        if not url.startswith(prefix) or not re.fullmatch(pattern, file):
            raise ValueError("录音与本局轨道或席位不符")
        original, targets = jobs.setdefault(file, (request, []))
        if original != request:
            raise ValueError("同一录音在双轨的内容不一致：" + file)
        targets.append(target)

    for track, frames in tracks.items():
        for frame in frames:
            if frame["game"] != game or frame.get("seat") or track == "public" and frame.get("observer"):
                raise ValueError("录像编号或轨道无效")
            config = frame["config"]
            voices = {s["id"]: s["voice"] for s in config["seats"]}

            def seat(i, text):
                if voices[i] not in tts.VOICES:
                    raise ValueError("录像声线不在清单中")
                return dict(voice=voices[i], text="过。" if text == "过" else text)

            def narration(target):
                # 原声分句保留了公告中的票型、结果等额外口播，不用屏幕短标题覆盖。
                text = "".join(caption for _, caption in target["cues"])
                return dict(voice=tts.ROSTER["judgeVoice"], text=text)

            if frame.get("audio"):
                speaker = frame.get("speaker") or 0
                args = seat(speaker, frame["line"]) if speaker else narration(frame)
                add(frame, rf"[1-9]\d*-{speaker}\.wav", **args)
            hidden = frame.get("observer", {})
            if hidden.get("audio"):
                if track != "director" or frame["phase"] != "night":
                    raise ValueError("夜行原声越界")
                dialogue = hidden.get("dialogue")
                args = (dict(segments=[seat(d["id"], d["text"]) for d in dialogue])
                        if dialogue else narration(hidden))
                add(hidden, r"d-[1-9]\d*-0\.wav", **args)
            if frame["phase"] == "end":
                for item in frame.get("postgame", []):
                    if item.get("audio"):
                        add(item, rf'p-{item["id"]}\.wav', **seat(item["id"], item["speech"]))
    return jobs


def revoice(model, directory, game):
    tracks = {name: read_json(directory / f"{name}-frames.json") for name in ("public", "director")}
    jobs = replay_jobs(tracks, game)
    with staging(directory, game) as work:
        files = []
        for i, (file, (request, targets)) in enumerate(jobs.items(), 1):
            print(f"重配原声 {i}/{len(jobs)}", file, flush=True)
            audio = tts.synthesize(model, gameId=game, file=file, **request)
            for target in targets:
                target["cues"] = audio["cues"]
            files.append((work / file, directory / "audio" / file))
        for name, frames in tracks.items():
            path = directory / f"{name}-frames.json"
            write_json(work / path.name, frames)
            files.append((work / path.name, path))
            # 归档日志按幕增量保存历史和心声，只同步对应音轨的时间戳。
            journal = path.with_suffix(".ndjson")
            if journal.exists():
                if journal.is_symlink():
                    raise ValueError("录像日志路径无效")
                rows = [json.loads(line) for line in journal.read_text("utf8").splitlines()]
                for file, (_, targets) in replay_jobs({name: rows}, game).items():
                    for target in targets:
                        target["cues"] = jobs[file][1][0]["cues"]
                with (work / journal.name).open("w", encoding="utf8") as out:
                    for row in rows:
                        out.write(json.dumps(row, ensure_ascii=False, separators=(",", ":")) + "\n")
                files.append((work / journal.name, journal))
        publish(files, work)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--revoice-replay", "--regenerate-replay", dest="game", metavar="GAME_ID",
                        help="同时重配该局已有的双轨原声和赛后复盘")
    parser.add_argument("--rebuild-anchors", action="store_true", help="重新设计全部声纹，默认复用已有锚点")
    parser.add_argument("--judge-only", action="store_true", help="只用现有法官声纹重制十三条静态旁白")
    parser.add_argument("--model", help="仅重制旁白时使用的离线模型仓库名或目录")
    args = parser.parse_args()
    if args.judge_only and (args.rebuild_anchors or args.game is not None):
        parser.error("仅重制旁白时不可重建声纹或重配录像")
    if args.model and not args.judge_only:
        parser.error("指定模型须同时使用 --judge-only")
    if args.game is not None:
        if not tts.valid_game(args.game):
            parser.error("录像编号无效")
        directory = Path(os.environ.get("WEREWOLF_REPLAY_ROOT", tts.ROOT / "replays")) / args.game
        if directory.is_symlink() or (directory / "audio").is_symlink():
            parser.error("录像路径无效")
        meta = read_json(directory / "meta.json")
        if meta["game"] != args.game or meta["status"] == "running":
            parser.error("只能重配本局已归档的录像")
    os.umask(0o077)
    # 设计锚点用的是 Ming 专属指令和 44.1 kHz 质检参数，独立于裁判默认模型。
    if not args.judge_only:
        tts.MODEL = "mlx-community/Ming-3.0-tts-0.5B-bf16"
    elif args.model:
        path = Path(args.model).expanduser()
        tts.MODEL = str(path.resolve()) if path.is_dir() else args.model
    model, device = tts.load()
    print("离线语音设备", device, flush=True)
    build(model, args.rebuild_anchors, args.judge_only)
    if args.game:
        revoice(model, directory, args.game)
    print("自然人声已生成，请重启裁判加载声纹与旁白时长。")


if __name__ == "__main__":
    main()
