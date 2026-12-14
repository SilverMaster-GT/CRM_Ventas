import { ImageStorageService } from './image-storage.service';

describe('ImageStorageService', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('resizes images and never returns an output above 200 KB', async () => {
    const bitmap = { width: 3000, height: 2000, close: vi.fn() };
    const canvasSizes: number[] = [];
    vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue(bitmap));
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      drawImage: vi.fn(),
      fillRect: vi.fn(),
    } as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (
      this: HTMLCanvasElement,
      callback,
      type,
    ) {
      canvasSizes.push(this.width);
      const size = this.width > 1200 ? 250 * 1024 : 180 * 1024;
      callback(new Blob([new Uint8Array(size)], { type }));
    });

    const service = new ImageStorageService();
    const compressed = await service['compress'](
      new File(['image'], 'product.png', { type: 'image/png' }),
    );

    expect(canvasSizes[0]).toBe(1280);
    expect(canvasSizes.some((width) => width < 1280)).toBe(true);
    expect(compressed.blob.size).toBeLessThanOrEqual(200 * 1024);
    expect(compressed.extension).toBe('webp');
    expect(bitmap.close).toHaveBeenCalledOnce();
  });

  it('rejects images that cannot be compressed below the egress size limit', async () => {
    const bitmap = { width: 1600, height: 1200, close: vi.fn() };
    vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue(bitmap));
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      drawImage: vi.fn(),
      fillRect: vi.fn(),
    } as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (
      this: HTMLCanvasElement,
      callback,
      type,
    ) {
      callback(new Blob([new Uint8Array(250 * 1024)], { type }));
    });

    const service = new ImageStorageService();
    await expect(
      service['compress'](new File(['image'], 'product.png', { type: 'image/png' })),
    ).rejects.toThrow('más de 200 KB');
    expect(bitmap.close).toHaveBeenCalledOnce();
  });
});
