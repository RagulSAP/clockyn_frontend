"""Rebuild the transparent 60-second Clockyn screenshot cards and Studio layer."""

import re
import uuid
from fractions import Fraction
from pathlib import Path

import av
import numpy as np
from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageFont


ROOT = Path(__file__).resolve().parents[1]
REPO_ROOT = ROOT.parent
OUTPUT = Path(__file__).resolve().parent
SOURCE = ROOT / "flow-120s" / "screens"
CARDS = OUTPUT / "screens"
STUDIO_ASSETS = ROOT / "video-cleanup" / "assets"
VIDEO_BACKGROUND = ROOT / "video-cleanup" / "sample-video.mp4"
LAYER = STUDIO_ASSETS / "Clockyn-screens-60s.mov"
WIDTH, HEIGHT, FPS = 1080, 1920, 24
MINT = (96, 238, 197, 255)
WHITE = (247, 250, 255, 255)
SUBTLE = (220, 232, 245, 255)
FONT_DIR = Path(r"C:\Windows\Fonts")
SCENES = (
    (9, 12, "guides", "GETTING STARTED", "Video Hub & FAQ",
     "Step-by-step guides. Quick answers.", (("025-028-videos.png", "Video Hub"),
                                              ("056-059-faq.png", "FAQ"))),
    (12, 15, "setup", "TEAM SETUP", "Build your team",
     "Add staff. Set shifts.", (("030-032-add.png", "Add staff"),
                                ("032-034-shifts.png", "Shift settings"))),
    (17, 20, "punch", "ATTENDANCE", "Punch in on site",
     "Face + location checks.", (("035-037-punch.png", "Punch in"),
                                  ("038-040-confirmed.png", "Confirmed"))),
    (20, 23, "working", "ATTENDANCE", "See who's working",
     "Today’s team at a glance.", (("040-043-working.png", "Working staff"),)),
    (23, 25, "leave", "TIME OFF", "Handle leave requests",
     "Review. Approve. Stay in control.", (("045-048-approve.png", "Leave approval"),)),
    (25, 28, "crm", "CUSTOMER FOLLOW-UP", "Assign every lead",
     "Keep customer follow-ups with your team.", (("051-054-assignment.png", "CRM assignment"),)),
    (28, 30, "chat", "TEAM COMMUNICATION", "Keep staff updated",
     "Team chats + announcements.", (("054-056-team-chat.png", "Team Chat"),)),
    (33, 36, "live-chat", "LIVE CHAT FOR ADMINS", "Real people. Ready to help.",
     "Monday–Friday · 10 AM–6 PM IST.", (("018-021-support.png", "Live Chat"),)),
    (38, 41, "reply", "LIVE CHAT", "Support on every plan",
     "No extra charge · Usually replies in 5 minutes.", (("074-080-reply.png", "Agent reply"),)),
    (41, 43, "mobile-pdf", "MONTHLY SUMMARY", "One employee. One PDF.",
     "Download the attendance report in the app.", (("082-085-pdf.png", "Mobile report"),)),
    (43, 45, "web-pdf", "MONTHLY SUMMARY", "The report on web, too.",
     "Open attendance reports on your computer.", (("085-088-web.png", "clockyn.in"),)),
    (45, 48, "export", "PAYROLL", "Export salary to Excel",
     "A clear monthly salary sheet.", (("090-093-salary.png", "Staff salary"),
                                       ("093-096-export.png", "Export options"))),
    (48, 51, "payslip", "EMPLOYEE VIEW", "Every payslip, clear.",
     "See earnings, deductions and take-home pay.", (("098-100-payslip.png", "Payslip"),
                                                      ("100-103-net-pay.png", "Net pay"))),
)


def font(name: str, size: int) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(str(FONT_DIR / name), size)


def draw_shadow(image: Image.Image, bounds: tuple[int, int, int, int],
                radius: int = 26, opacity: int = 166) -> None:
    mask = Image.new("L", image.size)
    ImageDraw.Draw(mask).rounded_rectangle(bounds, radius=radius, fill=opacity)
    mask = mask.filter(ImageFilter.GaussianBlur(radius * 0.64))
    shadow = Image.new("RGBA", image.size, (1, 7, 17, 0))
    shadow.putalpha(mask)
    image.alpha_composite(shadow)


def text_fit(text: str, start: int, maximum: int) -> ImageFont.FreeTypeFont:
    size = start
    while size > 27 and font("segoeuib.ttf", size).getlength(text) > maximum:
        size -= 1
    if font("segoeuib.ttf", size).getlength(text) > maximum:
        raise ValueError(f"Heading will not fit: {text}")
    return font("segoeuib.ttf", size)


def center_text(draw: ImageDraw.ImageDraw, text: str, xy: tuple[int, int], size: int,
                fill: tuple[int, ...], limit: int = 920, face: str = "segoeuib.ttf") -> None:
    selected = text_fit(text, size, limit) if face == "segoeuib.ttf" else font(face, size)
    draw.text(xy, text, font=selected, fill=fill, anchor="mm",
              stroke_width=3 if face == "segoeuib.ttf" else 1, stroke_fill=(3, 10, 21, 232))


def add_header(card: Image.Image, category: str, title: str, subtitle: str) -> None:
    icon = Image.open(REPO_ROOT / "assets" / "icon.png").convert("RGBA").resize((48, 48), Image.Resampling.LANCZOS)
    card.alpha_composite(icon, (60, 53))
    draw = ImageDraw.Draw(card)
    draw.text((120, 78), "Clockyn", font=font("segoeuib.ttf", 31), fill=WHITE, anchor="lm",
              stroke_width=2, stroke_fill=(3, 10, 21, 232))
    category_font = font("seguisb.ttf", 22)
    draw.text((1010, 78), category, font=category_font, fill=MINT, anchor="rm",
              stroke_width=2, stroke_fill=(3, 10, 21, 224))
    draw.line((65, 123, 1015, 123), fill=(223, 239, 248, 140), width=2)
    center_text(draw, title, (WIDTH // 2, 205), 68, WHITE, 950)
    center_text(draw, subtitle, (WIDTH // 2, 287), 34, MINT, 940, "seguisb.ttf")


def add_phone(card: Image.Image, screenshot_name: str, center_x: int, top: int,
              width: int, caption: str = "") -> tuple[int, int, int, int]:
    source = Image.open(SOURCE / screenshot_name).convert("RGB")
    height = round(width * source.height / source.width)
    screen = source.resize((width, height), Image.Resampling.LANCZOS)
    x, y = center_x - width // 2, top
    frame = (x - 17, y - 20, x + width + 17, y + height + 20)
    draw_shadow(card, (frame[0] - 13, frame[1] + 7, frame[2] + 13, frame[3] + 32),
                radius=31, opacity=185)
    draw = ImageDraw.Draw(card)
    draw.rounded_rectangle(frame, radius=31, fill=(5, 10, 19, 255),
                           outline=(157, 202, 219, 255), width=3)
    draw.rounded_rectangle((x - 6, y - 8, x + width + 6, y + height + 8),
                           radius=18, fill=(0, 3, 9, 255))
    draw.rounded_rectangle((center_x - 35, y - 2, center_x + 35, y + 3),
                           radius=3, fill=(68, 89, 106, 255))
    card.paste(screen, (x, y))
    if ImageChops.difference(card.crop((x, y, x + width, y + height)).convert("RGB"),
                             screen).getbbox():
        raise ValueError(f"Screenshot was altered while placing: {screenshot_name}")
    if caption:
        center_text(draw, caption, (center_x, frame[3] + 52), 30, WHITE, width + 80, "seguisb.ttf")
    return x, y, width, height


def add_web(card: Image.Image, screenshot_name: str, caption: str) -> None:
    source = Image.open(SOURCE / screenshot_name).convert("RGB")
    width = 930
    height = round(width * source.height / source.width)
    screen = source.resize((width, height), Image.Resampling.LANCZOS)
    x, y = (WIDTH - width) // 2, 632
    bounds = (x - 19, y - 18, x + width + 19, y + height + 42)
    draw_shadow(card, (bounds[0] - 15, bounds[1] + 8, bounds[2] + 15, bounds[3] + 33), 28, 180)
    draw = ImageDraw.Draw(card)
    draw.rounded_rectangle(bounds, radius=23, fill=(5, 10, 19, 255),
                           outline=(157, 202, 219, 255), width=3)
    card.paste(screen, (x, y))
    draw = ImageDraw.Draw(card)
    draw.rounded_rectangle((x + 280, y + height + 10, x + width - 280, y + height + 15),
                           radius=3, fill=(79, 100, 118, 255))
    draw.rounded_rectangle((x - 30, y + height + 30, x + width + 30, y + height + 47),
                           radius=8, fill=(138, 162, 183, 255))
    center_text(draw, caption, (WIDTH // 2, bounds[3] + 98), 33, WHITE, 920, "seguisb.ttf")
    if ImageChops.difference(card.crop((x, y, x + width, y + height)).convert("RGB"),
                             screen).getbbox():
        raise ValueError(f"Screenshot was altered while placing: {screenshot_name}")


def end_card() -> Image.Image:
    y, x = np.mgrid[0:HEIGHT, 0:WIDTH]
    color = np.zeros((HEIGHT, WIDTH, 3), dtype=np.float32) + np.array((6, 15, 29), dtype=np.float32)
    for cx, cy, radius, rgb in ((65, 80, 890, (3, 38, 42)), (1020, 1500, 810, (20, 32, 63))):
        glow = np.exp(-((x - cx) ** 2 + (y - cy) ** 2) / radius ** 2)[..., None]
        color += glow * np.array(rgb, dtype=np.float32)
    card = Image.fromarray(np.clip(color, 0, 255).astype(np.uint8), "RGB").convert("RGBA")
    icon = Image.open(REPO_ROOT / "assets" / "icon.png").convert("RGBA").resize((160, 160), Image.Resampling.LANCZOS)
    card.alpha_composite(icon, ((WIDTH - 160) // 2, 224))
    draw = ImageDraw.Draw(card)
    center_text(draw, "Clockyn", (540, 502), 110, WHITE, 860)
    center_text(draw, "Attendance   ·   Payroll   ·   CRM", (540, 620), 35, SUBTLE, 930, "seguisb.ttf")
    draw.rounded_rectangle((100, 760, 980, 1010), radius=37, fill=(10, 38, 48, 247),
                           outline=(68, 164, 144, 255), width=3)
    center_text(draw, "1 month free trial", (540, 855), 75, MINT, 820)
    center_text(draw, "For new companies", (540, 946), 32, WHITE, 810, "seguisb.ttf")
    center_text(draw, "Download the app", (540, 1150), 35, SUBTLE, 830, "seguisb.ttf")
    for cx, label in ((308, "Google Play"), (772, "App Store")):
        draw.rounded_rectangle((cx - 207, 1235, cx + 207, 1351), radius=27, fill=(245, 249, 253, 255))
        center_text(draw, label, (cx, 1293), 38, (8, 24, 39, 255), 365, "seguisb.ttf")
    center_text(draw, "clockyn.in", (540, 1473), 49, MINT, 790)
    return card


def render_cards() -> list[dict]:
    CARDS.mkdir(exist_ok=True)
    records: list[dict] = []
    for start, end, slug, category, title, subtitle, sources in SCENES:
        card = Image.new("RGBA", (WIDTH, HEIGHT), (0, 0, 0, 0))
        add_header(card, category, title, subtitle)
        if slug == "web-pdf":
            add_web(card, sources[0][0], sources[0][1])
        elif len(sources) == 1:
            phone_width = 565 if end - start >= 3 else 610
            add_phone(card, sources[0][0], WIDTH // 2, 390, phone_width, sources[0][1])
        else:
            for center, (image, label) in zip((293, 787), sources, strict=True):
                add_phone(card, image, center, 450, 432, label)
        path = CARDS / f"{start:02}-{end:02}-{slug}.png"
        card.save(path, optimize=True)
        records.append({"start": start, "end": end, "path": path, "card": card})

    final = end_card()
    path = CARDS / "54-60-download.png"
    final.save(path, optimize=True)
    records.append({"start": 54, "end": 60, "path": path, "card": final})
    return records


def make_preview(records: list[dict]) -> None:
    requested_frames = {round(i * 0.6 * FPS): i for i in range(len(records))}
    backgrounds_by_record: dict[int, Image.Image] = {}
    with av.open(str(VIDEO_BACKGROUND)) as source:
        video = source.streams.video[0]
        for frame_num, frame in enumerate(source.decode(video)):
            if frame_num in requested_frames:
                rgb = frame.reformat(width=270, height=480, format="rgb24")
                backgrounds_by_record[requested_frames[frame_num]] = Image.fromarray(rgb.to_ndarray())
            if len(backgrounds_by_record) == len(requested_frames):
                break
    if len(backgrounds_by_record) != len(requested_frames):
        raise ValueError("The sample video is too short to prepare a card preview.")

    tile_w, tile_h, columns = 282, 504, 5
    rows = (len(records) + columns - 1) // columns
    sheet = Image.new("RGB", (columns * tile_w + 24, rows * 550 + 32), (7, 15, 27))
    draw = ImageDraw.Draw(sheet)
    for i, record in enumerate(records):
        x, y = 12 + i % columns * tile_w, 15 + i // columns * 550
        canvas = Image.new("RGBA", (WIDTH, HEIGHT), (0, 0, 0, 0))
        canvas.alpha_composite(record["card"])
        frame = backgrounds_by_record[i].convert("RGBA").resize((WIDTH, HEIGHT), Image.Resampling.BILINEAR)
        frame.alpha_composite(canvas)
        thumb = frame.convert("RGB").resize((270, 480), Image.Resampling.LANCZOS)
        sheet.paste(thumb, (x, y))
        start, end = record["start"], record["end"]
        end_label = f"{end // 60:02}:{end % 60:02}"
        draw.text((x + 135, y + 516), f"00:{start:02} – {end_label}", anchor="mm",
                  font=font("seguisb.ttf", 24), fill=(104, 239, 198))
    sheet.save(OUTPUT / "preview.png", optimize=True)
    sheet.resize((880, round(sheet.height * 880 / sheet.width)), Image.Resampling.LANCZOS).save(
        OUTPUT / "review.jpg", quality=93)


def validate_script(records: list[dict]) -> None:
    prompt = (ROOT / "clockyn-flow-60s-4x15s.txt").read_text(encoding="utf-8")
    clips = re.findall(r"^BEGIN (0[1-4])\n(.*?)^END \1$", prompt, re.M | re.S)
    if [name for name, _ in clips] != ["01", "02", "03", "04"]:
        raise ValueError("The four 15-second prompts do not match the screen timeline.")
    for index, (_, clip) in enumerate(clips):
        times = re.findall(r"^(\d+)-(\d+)s\s", clip, re.M)
        current = 0
        for start, end in times:
            if int(start) != current or int(end) <= current:
                raise ValueError(f"Prompt {index + 1} has a missing or overlapping scene.")
            current = int(end)
        if current != 15:
            raise ValueError(f"Prompt {index + 1} runs for {current}, not 15 seconds.")
    previous = 0
    for record in records:
        if record["start"] < previous or record["end"] > 60:
            raise ValueError("Timed screenshot cards overlap or exceed the minute.")
        previous = record["end"]


def build_layer(records: list[dict]) -> None:
    by_second: list[Image.Image | None] = [None] * 60
    for record in records:
        for second in range(record["start"], record["end"]):
            if by_second[second] is not None:
                raise ValueError(f"Overlapping cards at {second} seconds.")
            by_second[second] = record["card"]

    blank = Image.new("RGBA", (WIDTH, HEIGHT), (0, 0, 0, 0))
    layer_path = STUDIO_ASSETS / "Clockyn-screens-60s.mov"
    pending_path = layer_path.with_name(f"{layer_path.stem}-{uuid.uuid4().hex}.mov")
    STUDIO_ASSETS.mkdir(exist_ok=True)
    try:
        with av.open(str(pending_path), mode="w", format="mov") as container:
            stream = container.add_stream("qtrle", rate=FPS)
            stream.codec_context.width = WIDTH
            stream.codec_context.height = HEIGHT
            stream.codec_context.pix_fmt = "argb"
            stream.codec_context.gop_size = FPS * 60
            for frame_num in range(FPS * 60):
                second = frame_num // FPS
                record = record_for_second(records, second) if by_second[second] is not None else None
                card = record["card"] if record is not None else None
                if card is None:
                    image = blank
                else:
                    local_frame = frame_num - record["start"] * FPS
                    duration_frames = (record["end"] - record["start"]) * FPS
                    entrance = min(1.0, local_frame / 4)
                    exit_progress = (0.0 if record["start"] == 54 else
                                     max(0.0, (local_frame - (duration_frames - 3)) / 2))
                    if record["start"] == 54:
                        offset = 0
                    else:
                        ease = 1 - (1 - entrance) ** 3
                        offset = round(76 * (1 - ease) + 22 * exit_progress)
                    opacity = round(255 * min(1.0, entrance * (1 - min(1.0, exit_progress))))
                    if offset or opacity != 255:
                        image = card.copy()
                        if opacity != 255:
                            alpha = image.getchannel("A").point(lambda value, a=opacity: value * a // 255)
                            image.putalpha(alpha)
                        if offset:
                            moved = blank.copy()
                            moved.alpha_composite(image, (0, offset))
                            image = moved
                    else:
                        image = card
                video_frame = av.VideoFrame.from_ndarray(np.asarray(image), format="rgba")
                video_frame.pts = frame_num
                video_frame.time_base = Fraction(1, FPS)
                for packet in stream.encode(video_frame):
                    container.mux(packet)
            for packet in stream.encode():
                container.mux(packet)

        with av.open(str(pending_path)) as container:
            stream = container.streams.video[0]
            if (stream.frames != 1440 or stream.average_rate != FPS
                    or stream.duration * stream.time_base != 60
                    or not any(c.is_alpha for c in stream.codec_context.format.components)):
                raise ValueError("The generated overlay has an incorrect duration, frame rate or alpha channel.")
        pending_path.replace(layer_path)
    finally:
        pending_path.unlink(missing_ok=True)


def record_for_second(records: list[dict], second: int) -> dict:
    for record in records:
        if record["start"] <= second < record["end"]:
            return record
    raise ValueError(f"No screenshot card at second {second}.")


if __name__ == "__main__":
    missing = [name for scene in SCENES for name, _ in scene[6] if not (SOURCE / name).is_file()]
    if missing:
        raise FileNotFoundError(f"Missing authentic Clockyn screen captures: {missing}")
    cards = render_cards()
    validate_script(cards)
    make_preview(cards)
    build_layer(cards)
    print(f"Rendered {len(cards) - 1} real-screen cards and one download card.")
    print(f"Preview: {OUTPUT / 'preview.png'}")
    print(f"Studio overlay: {LAYER}")
