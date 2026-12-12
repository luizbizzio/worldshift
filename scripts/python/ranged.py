"""Parts of a large file on a server, asked for by byte ranges: enough to read one overview of a
GeoTIFF of many gigabytes without downloading the rest."""
import io
import time
import urllib.request

AGENT = "data-pipeline/1.0"
BLOCK = 1 << 16


def get(url, first, last, tries=5):
    """The bytes from `first` to `last`, both included."""
    for attempt in range(tries):
        try:
            request = urllib.request.Request(url, headers={"User-Agent": AGENT, "Range": f"bytes={first}-{last}"})
            with urllib.request.urlopen(request, timeout=120) as answer:
                if answer.status != 206:
                    raise ValueError(f"the server answered {answer.status}, not with the part asked for")
                body = answer.read()
            if len(body) != last - first + 1:
                raise ValueError(f"{len(body)} bytes of {last - first + 1}")
            return body
        except Exception:
            if attempt == tries - 1:
                raise
            time.sleep(3 * (attempt + 1))


class RangeFile(io.RawIOBase):
    """A read-only file over HTTP: blocks are asked for as they are read, and kept."""

    def __init__(self, url, size):
        self.url, self.size, self.at, self.blocks = url, size, 0, {}
        self.name = url.rsplit("/", 1)[-1]

    def readable(self):
        return True

    def seekable(self):
        return True

    def tell(self):
        return self.at

    def seek(self, offset, whence=0):
        self.at = offset + (0 if whence == 0 else self.at if whence == 1 else self.size)
        return self.at

    def read(self, n=-1):
        if n < 0:
            n = self.size - self.at
        n = max(0, min(n, self.size - self.at))
        out = bytearray()
        while len(out) < n:
            k = self.at // BLOCK
            if k not in self.blocks:
                self.blocks[k] = get(self.url, k * BLOCK, min(self.size, (k + 1) * BLOCK) - 1)
            part = self.blocks[k][self.at - k * BLOCK:][:n - len(out)]
            out += part
            self.at += len(part)
        return bytes(out)
