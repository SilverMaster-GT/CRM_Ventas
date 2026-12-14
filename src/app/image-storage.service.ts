import { Injectable } from '@angular/core';
import { environment } from '../environments/environment';

const MAX_SOURCE_SIZE = 15 * 1024 * 1024;
const MAX_OUTPUT_SIZE = 200 * 1024;
const MAX_IMAGE_DIMENSION = 1280;

interface CompressedImage {
  blob: Blob;
  extension: 'webp' | 'jpg' | 'png';
}

@Injectable({ providedIn: 'root' })
export class ImageStorageService {
  async upload(
    file: File,
    objectPath: string,
    firebaseIdToken: string,
  ): Promise<string> {
    this.validateConfiguration();
    if (!file.type.startsWith('image/')) {
      throw new Error('Selecciona un archivo de imagen válido.');
    }
    if (file.size > MAX_SOURCE_SIZE) {
      throw new Error('La imagen original debe pesar menos de 15 MB.');
    }

    const compressed = await this.compress(file);
    const path = `${objectPath}.${compressed.extension}`;
    const bucket = encodeURIComponent(environment.supabase.bucket);
    const encodedPath = path.split('/').map(encodeURIComponent).join('/');
    const endpoint = new URL(
      `/storage/v1/object/${bucket}/${encodedPath}`,
      environment.supabase.url,
    );
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        apikey: environment.supabase.anonKey,
        Authorization: `Bearer ${firebaseIdToken}`,
        'cache-control': 'max-age=31536000',
        'content-type': compressed.blob.type,
        'x-upsert': 'true',
      },
      body: compressed.blob,
    });
    if (!response.ok) {
      const responseBody = await response.text();
      let detail = response.statusText;
      try {
        const parsed: unknown = JSON.parse(responseBody);
        if (typeof parsed === 'string') {
          detail = parsed;
        } else if (parsed && typeof parsed === 'object') {
          const errorData = parsed as Record<string, unknown>;
          const message = errorData['message'] ?? errorData['error'];
          if (typeof message === 'string') detail = message;
        }
      } catch {
        if (responseBody) detail = responseBody;
      }
      if (/["']alg["'].*Algorithm.*not allowed/i.test(detail)) {
        detail =
          'Supabase no reconoce la firma del token Firebase. En Authentication > Third-party Auth, verifica que esté habilitada la integración Firebase para el proyecto test1-d6268. Consulta también los requisitos de claims en el README.';
      }
      throw new Error(`No se pudo subir la imagen a Supabase: ${detail}`);
    }

    return new URL(
      `/storage/v1/object/public/${bucket}/${encodedPath}`,
      environment.supabase.url,
    ).toString();
  }

  private validateConfiguration(): void {
    if (!environment.supabase.url || !environment.supabase.anonKey) {
      throw new Error(
        'Configura la URL y la clave pública de Supabase en environment.ts para habilitar las imágenes.',
      );
    }
    try {
      const url = new URL(environment.supabase.url);
      if (url.protocol !== 'https:') throw new Error();
    } catch {
      throw new Error('La URL de Supabase debe ser válida y usar HTTPS.');
    }
    if (!environment.supabase.bucket.trim()) {
      throw new Error('Configura el bucket público de imágenes de Supabase.');
    }
  }

  private async compress(file: File): Promise<CompressedImage> {
    let bitmap: ImageBitmap;
    try {
      bitmap = await createImageBitmap(file);
    } catch {
      throw new Error('No se pudo leer la imagen. Prueba con otro archivo.');
    }

    try {
      const scale = Math.min(1, MAX_IMAGE_DIMENSION / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement('canvas');
      const sourceWidth = Math.max(1, Math.round(bitmap.width * scale));
      const sourceHeight = Math.max(1, Math.round(bitmap.height * scale));
      canvas.width = sourceWidth;
      canvas.height = sourceHeight;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('El navegador no pudo preparar la imagen.');

      let hasSupportedFormat = false;
      for (const [type, extension] of [
        ['image/webp', 'webp'],
        ['image/jpeg', 'jpg'],
      ] as const) {
        let width = sourceWidth;
        let height = sourceHeight;
        let supported = true;
        for (let resize = 0; resize < 8; resize++) {
          canvas.width = width;
          canvas.height = height;
          if (type === 'image/jpeg') {
            context.fillStyle = '#fff';
            context.fillRect(0, 0, width, height);
          }
          context.drawImage(bitmap, 0, 0, width, height);
          let quality = 0.82;
          while (quality >= 0.62) {
            const blob = await this.canvasBlob(canvas, type, quality);
            if (blob.type !== type) {
              supported = false;
              break;
            }
            hasSupportedFormat = true;
            if (blob.size <= MAX_OUTPUT_SIZE) {
              return { blob, extension };
            }
            quality = Math.round((quality - 0.1) * 100) / 100;
          }
          if (!supported || Math.max(width, height) <= 320) break;
          const resizeScale =
            Math.max(width, height) * 0.82 < 320
              ? 320 / Math.max(width, height)
              : 0.82;
          width = Math.max(1, Math.round(width * resizeScale));
          height = Math.max(1, Math.round(height * resizeScale));
        }
      }

      if (!hasSupportedFormat) {
        throw new Error('El navegador no pudo convertir la imagen a WebP o JPEG.');
      }
      throw new Error(
        'La imagen sigue pesando más de 200 KB después de optimizarla. Prueba con una imagen menos detallada o de menor resolución.',
      );
    } finally {
      bitmap.close();
    }
  }

  private canvasBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob> {
    return new Promise((resolve, reject) => {
      canvas.toBlob(
        (blob) => {
          if (!blob) {
            reject(new Error('El navegador no pudo comprimir la imagen.'));
            return;
          }
          resolve(blob);
        },
        type,
        quality,
      );
    });
  }
}
