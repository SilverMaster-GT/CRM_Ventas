export interface Catalog {
  id: string;
  name: string;
  slogan: string;
  description: string;
  coverImageUrl: string;
  published: boolean;
  ownerUid: string;
  ownerEmail: string;
  coOwnerUids: string[];
  coOwnerEmails: string[];
  isGeneral: boolean;
}

export type SaleType = 'stock' | 'unique';

export interface Product {
  id: string;
  name: string;
  description: string;
  imageUrl: string;
  price: number;
  currency: string;
  saleType: SaleType;
  stockQuantity: number;
  available: boolean;
}

export type ProductDraft = Omit<Product, 'id'>;

export interface CatalogState {
  catalogs: Catalog[];
  products: Product[];
}

export function catalogDocumentId(name: string): string {
  const slug = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 100)
    .replace(/-+$/g, '');
  return slug || 'catalogo';
}

export function normalizeProduct(product: Product): Product {
  const stockQuantity =
    product.saleType === 'unique'
      ? product.stockQuantity > 0
        ? 1
        : 0
      : Math.max(0, Math.floor(Number(product.stockQuantity) || 0));
  return { ...product, stockQuantity, available: stockQuantity > 0 };
}

export function buildPreviewUrl(baseUrl: string, catalogId: string, productId: string): string {
  const url = new URL(baseUrl);
  url.searchParams.set('catalogId', catalogId);
  url.searchParams.set('productId', productId);
  return url.toString();
}
