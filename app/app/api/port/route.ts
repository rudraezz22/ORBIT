import { NextResponse } from 'next/server';
import path from 'path';
import { readFile } from 'fs/promises';

export async function GET() {
  try {
    // .port file is at project root (one level above Next.js project root)
    const filePath = path.join(process.cwd(), '..', '.port');
    const content = await readFile(filePath, 'utf8');
    const port = Number.parseInt(content.trim(), 10);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      console.error(`Invalid backend port file content: ${JSON.stringify(content.trim())}`);
      return NextResponse.json({ error: 'Invalid backend port file.' }, { status: 500 });
    }
    return NextResponse.json({ port });
  } catch (error) {
    console.error('Error reading port file:', error);
    return NextResponse.json({ error: 'Backend port file is unavailable.' }, { status: 500 });
  }
}
