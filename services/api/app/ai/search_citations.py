import re
from urllib.parse import quote, urlsplit


def cited_text(part: dict) -> str:
    text = part["text"]
    edits = []
    for citation in part.get("annotations", []):
        if citation.get("type") != "url_citation":
            continue
        url = citation["url"]
        try:
            parsed = urlsplit(url)
            if parsed.scheme not in ("https", "http") or not parsed.hostname:
                continue
        except ValueError:
            continue
        if any(character.isspace() or ord(character) < 32 for character in url):
            continue
        destination = quote(url, safe=":/?&=%#@+~;,$!-._")
        title = " ".join((citation.get("title") or parsed.hostname).split())
        label = re.sub(r"([\\\[\]*_\x60<>])", r"\\\1", title)
        link = f"[{label}]({destination})"
        start = citation.get("start_index")
        end = citation.get("end_index")
        if not isinstance(start, int) or not isinstance(end, int) or not 0 <= start <= end <= len(text):
            start = end = len(text)
        span = text[start:end].strip()
        marker = re.fullmatch(r"(?:【[^】]*】|\ue200cite\ue202[^\ue201]*\ue201|\[\d+\])", span)
        if not marker:
            if f"]({url})" in text or f"]({destination})" in text:
                continue
            start = end
        edits.append((start, end, link))

    result = []
    cursor = 0
    last_end = -1
    seen = set()
    for start, end, link in sorted(edits, key=lambda edit: (edit[0], edit[1])):
        if end != last_end:
            seen.clear()
        result.append(text[cursor:max(cursor, start)])
        if link not in seen:
            result.append(" " + link)
            seen.add(link)
        last_end = end
        cursor = max(cursor, end)
    result.append(text[cursor:])
    return "".join(result)


def message_text(item: dict) -> str:
    parts = []
    for part in item["content"]:
        if part["type"] == "output_text":
            parts.append(cited_text(part))
        elif part["type"] == "refusal":
            parts.append(part["refusal"])
    return "".join(parts)


def response_text(response: dict) -> str:
    return "\n\n".join(message_text(item) for item in response["output"] if item["type"] == "message")
