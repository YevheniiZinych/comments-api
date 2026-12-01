import {
  Injectable,
  BadRequestException,
  NotFoundException,
} from '@nestjs/common';

import { ConfigService } from '@nestjs/config';

import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
  NoSuchKey,
} from '@aws-sdk/client-s3';

import sharp, { type Metadata } from 'sharp';

import { randomUUID } from 'crypto';
import * as path from 'path';
import 'multer';

export interface StoredFile {
  originalName: string;
  filename: string;
  mimeType: string;
  size: number;
  path: string;
}

@Injectable()
export class UploadsService {
  private readonly client: S3Client;
  private readonly bucket: string;

  constructor(private readonly config: ConfigService) {
    const accountId = this.config.getOrThrow<string>('storage.accountId');

    this.bucket = this.config.getOrThrow<string>('storage.bucket');

    this.client = new S3Client({
      region: 'auto',
      endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
      credentials: {
        accessKeyId: this.config.getOrThrow<string>('storage.accessKeyId'),
        secretAccessKey: this.config.getOrThrow<string>('storage.secretAccessKey'),
      },
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
    });
  }

  async saveFile(file: Express.Multer.File): Promise<StoredFile> {
    if (!file) {
      throw new BadRequestException('File is required');
    }

    const originalName = path.basename(file.originalname);
    const extension = path.extname(originalName).toLowerCase();

    if (extension === '.txt') {
      return this.saveTextFile(file, originalName);
    }

    return this.saveImage(file, originalName, extension);
  }

  async readFile(key: string): Promise<Buffer> {
    try {
      const object = await this.client.send(
        new GetObjectCommand({
          Bucket: this.bucket,
          Key: key,
        }),
      );

      if (!object.Body) {
        throw new NotFoundException('File not found');
      }

      return Buffer.from(await object.Body.transformToByteArray());
    } catch (error) {
      if (error instanceof NotFoundException || error instanceof NoSuchKey) {
        throw new NotFoundException('File not found');
      }

      throw error;
    }
  }

  async removeFile(key: string): Promise<void> {
    await this.client
      .send(
        new DeleteObjectCommand({
          Bucket: this.bucket,
          Key: key,
        }),
      )
      .catch(() => undefined);
  }

  private async saveTextFile(
    file: Express.Multer.File,
    originalName: string,
  ): Promise<StoredFile> {
    const MAX_SIZE = 100 * 1024;

    if (file.size > MAX_SIZE) {
      throw new BadRequestException('TXT file must not exceed 100 KB');
    }

    try {
      const text = new TextDecoder('utf-8', { fatal: true }).decode(file.buffer);

      if (text.includes('\0')) {
        throw new Error('Binary content');
      }
    } catch {
      throw new BadRequestException('Invalid TXT file content');
    }

    const filename = `${randomUUID()}.txt`;

    await this.upload(filename, file.buffer, 'text/plain');

    return {
      originalName,
      filename,
      mimeType: 'text/plain',
      size: file.size,
      path: this.objectKey(filename),
    };
  }

  private async saveImage(
    file: Express.Multer.File,
    originalName: string,
    extension: string,
  ): Promise<StoredFile> {
    let metadata: Metadata;

    try {
      metadata = await sharp(file.buffer, { animated: true }).metadata();
    } catch {
      throw new BadRequestException('Invalid image file');
    }

    const formats = {
      jpg: { format: 'jpeg', mimeType: 'image/jpeg' },
      jpeg: { format: 'jpeg', mimeType: 'image/jpeg' },
      png: { format: 'png', mimeType: 'image/png' },
      gif: { format: 'gif', mimeType: 'image/gif' },
    };

    const extensionWithoutDot = extension.slice(1) as keyof typeof formats;
    const formatInfo = formats[extensionWithoutDot];

    if (!formatInfo || metadata.format !== formatInfo.format) {
      throw new BadRequestException('Only JPG, PNG and GIF images are allowed');
    }

    let image = sharp(file.buffer, { animated: true }).resize({
      width: 320,
      height: 240,
      fit: 'inside',
      withoutEnlargement: true,
    });

    switch (formatInfo.format) {
      case 'jpeg':
        image = image.jpeg();
        break;
      case 'png':
        image = image.png();
        break;
      case 'gif':
        image = image.gif();
        break;
    }

    const result = await image.toBuffer();
    const filename = `${randomUUID()}.${extensionWithoutDot}`;

    await this.upload(filename, result, formatInfo.mimeType);

    return {
      originalName,
      filename,
      mimeType: formatInfo.mimeType,
      size: result.length,
      path: this.objectKey(filename),
    };
  }

  private objectKey(filename: string): string {
    return `comments/${filename}`;
  }

  private async upload(
    filename: string,
    body: Buffer,
    contentType: string,
  ): Promise<void> {
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: this.objectKey(filename),
        Body: body,
        ContentType: contentType,
      }),
    );
  }
}