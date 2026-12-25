#!/usr/bin/env node
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { loadConfig } from './config.js';
import { registerTools } from './tools.js';

const VERSION = '1.0.0';

function printHelp(): void {
  process.stdout.write(`cctv-mcp v${VERSION}

MCP server for IP/CCTV cameras (RTSP, ONVIF, HLS, HTTP).

Usage:
  npx cctv-mcp [options]

Options:
  --version    Print version and exit
  --help       Print this help and exit

Configuration:
  Set CCTV_MCP_CONFIG env var to your cameras.json path, or place cameras.json
  in the current directory. See cameras.example.json for format.

Tools provided:
  list_cameras, test_camera, get_snapshot, ask_camera,
  check_motion, watch_camera, move_camera, goto_preset

Homepage: https://insightcam.si
`);
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);

  if (args.includes('--version')) {
    process.stdout.write(`${VERSION}\n`);
    process.exit(0);
  }

  if (args.includes('--help') || args.includes('-h')) {
    printHelp();
    process.exit(0);
  }

  let config;
  try {
    config = loadConfig();
  } catch (err) {
    process.stderr.write(`cctv-mcp: config error: ${err instanceof Error ? err.message : err}\n`);
    process.exit(1);
  }

  const server = new McpServer({
    name: 'cctv-mcp',
    version: VERSION,
  });

  registerTools(server, config);

  const transport = new StdioServerTransport();
  await server.connect(transport);

  process.stderr.write(
    `cctv-mcp v${VERSION} running on stdio. ${config.cameras.length} camera(s) loaded.\n`
  );
}

main().catch((err) => {
  process.stderr.write(`cctv-mcp: fatal error: ${err instanceof Error ? err.message : err}\n`);
  process.exit(1);
});
