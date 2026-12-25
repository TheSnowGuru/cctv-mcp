# cctv-mcp

Open-source MCP server to connect IP/CCTV cameras (RTSP, ONVIF, HLS, HTTP) to AI assistants like Claude, Cursor, and Windsurf.

## Quick Start

```bash
npx cctv-mcp
```

Create a `cameras.json` file (see [cameras.example.json](cameras.example.json)) and set the `CCTV_MCP_CONFIG` environment variable, or place the file in your working directory.

**Requirements:** Node.js >=18, [ffmpeg](https://ffmpeg.org/download.html) in PATH

## Claude Desktop Config

```json
{
  "mcpServers": {
    "cctv": {
      "command": "npx",
      "args": ["cctv-mcp"],
      "env": {
        "CCTV_MCP_CONFIG": "/path/to/cameras.json"
      }
    }
  }
}
```

## Cursor Config

```json
{
  "mcp": {
    "servers": {
      "cctv": {
        "command": "npx",
        "args": ["cctv-mcp"],
        "env": {
          "CCTV_MCP_CONFIG": "/path/to/cameras.json"
        }
      }
    }
  }
}
```

## Windsurf Config

```json
{
  "mcpServers": {
    "cctv": {
      "command": "npx",
      "args": ["cctv-mcp"],
      "env": {
        "CCTV_MCP_CONFIG": "/path/to/cameras.json"
      }
    }
  }
}
```

## cameras.json Format

```json
{
  "snapshotTimeoutMs": 10000,
  "maxFrameAgeSec": 30,
  "cameras": [
    {
      "id": "front-door",
      "name": "Front Door",
      "protocol": "rtsp",
      "url": "rtsp://admin:password@192.168.1.100:554/stream1",
      "snapshotUrl": "http://192.168.1.100/snapshot.jpg",
      "allowPtz": false
    },
    {
      "id": "parking",
      "name": "Parking Lot",
      "protocol": "rtsp",
      "url": "rtsp://admin:password@192.168.1.101:554/ch0",
      "onvif": {
        "url": "http://192.168.1.101:80/onvif/device_service",
        "username": "admin",
        "password": "password",
        "profileToken": "Profile_1"
      },
      "allowPtz": true,
      "motionThreshold": 2.5
    }
  ]
}
```

**Protocols supported:** `rtsp`, `rtsps`, `hls`, `http`, `onvif`

## Tools

| Tool | Description |
|------|-------------|
| `list_cameras` | List all configured cameras (id, name, protocol, redacted URL, PTZ status) |
| `test_camera` | Test live connectivity and measure capture latency |
| `get_snapshot` | Fetch a live JPEG snapshot (returned as MCP image content) |
| `ask_camera` | Ask a question about what the camera currently sees — returns live frame + context |
| `check_motion` | Detect motion by comparing two frames separated by a configurable delay |
| `watch_camera` | Capture a live frame and motion data for evaluating a plain-language rule |
| `move_camera` | ONVIF PTZ continuous move (requires `allowPtz: true`) |
| `goto_preset` | Jump to a saved ONVIF PTZ preset (requires `allowPtz: true`) |

## Privacy & Safety Guarantees

- **100% local** — no data leaves your network; all processing happens on your machine
- **Credential redaction** — camera passwords are stripped from all tool outputs, logs, and error messages; the AI never sees credentials
- **Read-only by default** — PTZ control is disabled unless you explicitly set `allowPtz: true` per camera
- **No facial recognition** — cctv-mcp captures and transmits frames only; it performs no biometric analysis
- **No inference claims** — cctv-mcp makes no claims about theft, shoplifting, or concealment detection; it provides raw visual access to your cameras

## Development

```bash
npm install
npm run build
npm test
```

## Hosted Cloud Alternative

For 24/7 cloud monitoring, mobile and Telegram alerts, multi-camera team access, and managed infrastructure — see [InsightCam](https://insightcam.si).

Contact: hello@insightcam.si

## License

MIT © 2026 Offpista Ltd / InsightCam
