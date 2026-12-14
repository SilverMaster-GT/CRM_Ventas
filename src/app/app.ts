import { CommonModule } from '@angular/common';
import { Component, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { User } from 'firebase/auth';
import {
  CATALOG_TEMPLATES,
  CatalogOrder,
  Catalog,
  CatalogTemplate,
  Product,
  ProductDraft,
  normalizeProduct,
} from './catalog.models';
import { CatalogService } from './catalog.service';
import { OrdersPanel } from './orders-panel';

const EMPTY_PRODUCT: ProductDraft = {
  name: '',
  description: '',
  imageUrl: '',
  price: 0,
  currency: 'MXN',
  saleType: 'stock',
  stockQuantity: 0,
  available: false,
};

const EMPTY_CATALOG = (): Omit<
  Catalog,
  'id' | 'ownerUid' | 'ownerEmail' | 'coOwnerUids' | 'coOwnerEmails'
> => ({
  name: '',
  slogan: '',
  template: 'base',
  description: '',
  coverImageUrl: '',
  published: false,
  isGeneral: false,
});

@Component({
  imports: [CommonModule, FormsModule, OrdersPanel],
  selector: 'app-root',
  styleUrl: './app.scss',
  templateUrl: './app.html',
})
export class App implements OnInit {
  readonly catalogs = signal<Catalog[]>([]);
  readonly catalog = signal<Catalog | null>(null);
  readonly products = signal<Product[]>([]);
  readonly currentUser = signal<User | null>(null);
  readonly loading = signal(true);
  readonly saving = signal(false);
  readonly error = signal('');
  readonly notice = signal('');
  readonly searchTerm = signal('');
  readonly statusFilter = signal<'all' | 'available' | 'unavailable'>('all');
  readonly orders = signal<CatalogOrder[]>([]);
  readonly ordersLoading = signal(false);
  readonly activeSection = signal<'products' | 'orders'>('products');
  readonly savingOrderId = signal<string | null>(null);
  readonly catalogEditorOpen = signal(false);
  readonly productEditorOpen = signal(false);
  readonly shareEditorOpen = signal(false);
  readonly appSettingsEditorOpen = signal(false);
  readonly catalogTemplateLabels = CATALOG_TEMPLATES;
  readonly catalogTemplateKeys = Object.keys(CATALOG_TEMPLATES) as CatalogTemplate[];
  readonly previewBaseUrl: ReturnType<typeof signal<string>>;
  catalogImagePreview = '';
  productImagePreview = '';

  email = '';
  password = '';
  isRegistering = false;
  shareEmail = '';
  previewUrlDraft = '';
  catalogDraft = EMPTY_CATALOG();
  productDraft: ProductDraft = { ...EMPTY_PRODUCT };
  editingCatalogId: string | null = null;
  editingProductId: string | null = null;
  private catalogImageFile: File | null = null;
  private productImageFile: File | null = null;
  private noticeTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly catalogService: CatalogService) {
    this.previewBaseUrl = signal(catalogService.defaultCatalogPreviewUrl);
  }

  ngOnInit(): void {
    this.catalogService.watchAuth((user) => {
      this.currentUser.set(user);
      if (user) {
        void this.refreshCatalogs();
      } else {
        this.catalogs.set([]);
        this.catalog.set(null);
        this.products.set([]);
        this.orders.set([]);
        this.loading.set(false);
      }
    });
  }

  get filteredProducts(): Product[] {
    const query = this.searchTerm().trim().toLocaleLowerCase('es-MX');
    return this.products().filter((product) => {
      const matchesQuery =
        !query ||
        product.name.toLocaleLowerCase('es-MX').includes(query) ||
        product.description.toLocaleLowerCase('es-MX').includes(query);
      const matchesStatus =
        this.statusFilter() === 'all' ||
        (this.statusFilter() === 'available' && product.available) ||
        (this.statusFilter() === 'unavailable' && !product.available);
      return matchesQuery && matchesStatus;
    });
  }

  get availableCount(): number {
    return this.products().filter((product) => product.available).length;
  }

  get inventoryValue(): number {
    return this.products().reduce(
      (total, product) => total + product.price * product.stockQuantity,
      0,
    );
  }

  isCatalogOwner(catalog: Catalog | null = this.catalog()): boolean {
    if (!catalog) return false;
    return catalog.ownerUid === this.currentUser()?.uid;
  }

  canEditCatalog(catalog: Catalog | null = this.catalog()): boolean {
    if (!catalog) return false;
    const uid = this.currentUser()?.uid;
    return (
      catalog.isGeneral ||
      catalog.ownerUid === uid ||
      catalog.coOwnerUids.includes(uid ?? '')
    );
  }

  canManageOrders(catalog: Catalog | null = this.catalog()): boolean {
    const uid = this.currentUser()?.uid;
    return Boolean(
      catalog &&
        uid &&
        (catalog.ownerUid === uid || catalog.coOwnerUids.includes(uid)),
    );
  }

  isAdministrator(): boolean {
    return this.catalogService.isAdministrator(this.currentUser()?.uid);
  }

  hasCatalogImage(): boolean {
    return Boolean(this.catalogImageFile || this.catalogDraft.coverImageUrl);
  }

  hasProductImage(): boolean {
    return Boolean(this.productImageFile || this.productDraft.imageUrl);
  }

  async submitAuth(): Promise<void> {
    this.error.set('');
    this.saving.set(true);
    try {
      if (this.isRegistering) {
        await this.catalogService.register(this.email.trim(), this.password);
        this.showNotice('Cuenta creada. Verifica tu correo y vuelve para iniciar sesión.');
      } else {
        await this.catalogService.signIn(this.email.trim(), this.password);
      }
      this.password = '';
    } catch (error: unknown) {
      this.error.set(this.errorMessage(error));
    } finally {
      this.saving.set(false);
    }
  }

  async signOut(): Promise<void> {
    try {
      await this.catalogService.signOut();
    } catch (error: unknown) {
      this.error.set(this.errorMessage(error));
    }
  }

  async refreshCatalogs(): Promise<void> {
    this.loading.set(true);
    this.error.set('');
    try {
      const catalogs = await this.catalogService.loadCatalogs();
      const previewBaseUrl = await this.catalogService.loadCatalogPreviewUrl();
      this.catalogs.set(catalogs);
      this.previewBaseUrl.set(previewBaseUrl);
      const selectedCatalog =
        catalogs.find((item) => item.id === this.catalog()?.id) ?? catalogs[0] ?? null;
      this.catalog.set(selectedCatalog);
      this.products.set(
        selectedCatalog ? await this.catalogService.loadProducts(selectedCatalog.id) : [],
      );
    } catch (error: unknown) {
      this.error.set(this.errorMessage(error));
      this.catalogs.set([]);
      this.catalog.set(null);
      this.products.set([]);
      this.orders.set([]);
    } finally {
      this.loading.set(false);
    }
  }

  async selectCatalog(catalog: Catalog): Promise<void> {
    if (catalog.id === this.catalog()?.id) return;
    this.loading.set(true);
    this.error.set('');
    this.catalog.set(catalog);
    this.searchTerm.set('');
    this.activeSection.set('products');
    this.orders.set([]);
    try {
      this.products.set(await this.catalogService.loadProducts(catalog.id));
    } catch (error: unknown) {
      this.error.set(this.errorMessage(error));
      this.products.set([]);
    } finally {
      this.loading.set(false);
    }
  }

  async refreshOrders(): Promise<void> {
    const catalog = this.catalog();
    if (!catalog || !this.canManageOrders(catalog)) {
      this.orders.set([]);
      return;
    }

    this.ordersLoading.set(true);
    try {
      this.orders.set(await this.catalogService.loadOrders(catalog.id));
    } catch (error: unknown) {
      this.orders.set([]);
      this.error.set(`No se pudieron cargar los pedidos: ${this.errorMessage(error)}`);
    } finally {
      this.ordersLoading.set(false);
    }
  }

  async openOrders(): Promise<void> {
    this.activeSection.set('orders');
    await this.refreshOrders();
  }

  async saveOrderTracking(order: CatalogOrder): Promise<void> {
    if (!this.canManageOrders()) return;
    this.savingOrderId.set(order.id);
    this.error.set('');
    try {
      await this.catalogService.saveOrderTracking(order);
      await this.refreshOrders();
      this.showNotice('Seguimiento actualizado');
    } catch (error: unknown) {
      this.error.set(this.errorMessage(error));
    } finally {
      this.savingOrderId.set(null);
    }
  }

  async confirmOrder(order: CatalogOrder): Promise<void> {
    if (!this.canManageOrders() || order.status !== 'pending_crm_follow_up') return;
    if (!window.confirm(`¿Confirmar la venta de "${order.product.name}"?`)) return;

    this.savingOrderId.set(order.id);
    this.error.set('');
    try {
      await this.catalogService.confirmOrder(order.id);
      await this.refreshOrders();
      this.showNotice('Venta confirmada');
    } catch (error: unknown) {
      this.error.set(this.errorMessage(error));
    } finally {
      this.savingOrderId.set(null);
    }
  }

  async returnOrderToStock(order: CatalogOrder): Promise<void> {
    if (!this.canManageOrders() || order.status !== 'pending_crm_follow_up') return;
    const confirmed = window.confirm(
      `¿La venta de "${order.product.name}" no se confirmó? Se cancelará el pedido y se devolverá una unidad al inventario.`,
    );
    if (!confirmed) return;

    this.savingOrderId.set(order.id);
    this.error.set('');
    try {
      const restoredQuantity = await this.catalogService.cancelOrderAndRestoreStock(order.id);
      this.products.update((items) =>
        items.map((product) =>
          product.id === order.productId
            ? { ...product, stockQuantity: restoredQuantity, available: true }
            : product,
        ),
      );
      await this.refreshOrders();
      this.showNotice('Pedido cancelado; unidad devuelta a stock');
    } catch (error: unknown) {
      this.error.set(this.errorMessage(error));
    } finally {
      this.savingOrderId.set(null);
    }
  }

  openNewCatalog(): void {
    this.error.set('');
    this.editingCatalogId = null;
    this.catalogDraft = EMPTY_CATALOG();
    this.catalogImageFile = null;
    this.setCatalogImagePreview('');
    this.catalogEditorOpen.set(true);
  }

  openCatalogEditor(): void {
    const catalog = this.catalog();
    if (!catalog) return;
    this.error.set('');
    this.editingCatalogId = catalog.id;
    this.catalogDraft = {
      name: catalog.name,
      slogan: catalog.slogan,
      template: catalog.template,
      description: catalog.description,
      coverImageUrl: catalog.coverImageUrl,
      published: catalog.published,
      isGeneral: catalog.isGeneral,
    };
    this.catalogImageFile = null;
    this.setCatalogImagePreview(catalog.coverImageUrl);
    this.catalogEditorOpen.set(true);
  }

  closeCatalogEditor(): void {
    this.catalogEditorOpen.set(false);
    this.catalogImageFile = null;
    this.setCatalogImagePreview('');
  }

  onCatalogImageSelected(event: Event): void {
    const file = this.selectedImage(event);
    if (!file) return;
    this.catalogImageFile = file;
    this.setCatalogImagePreview(URL.createObjectURL(file));
  }

  async saveCatalog(): Promise<void> {
    this.saving.set(true);
    this.error.set('');
    try {
      if (this.editingCatalogId) {
        const catalog = this.catalog();
        if (!catalog) throw new Error('Selecciona un catálogo antes de editarlo.');
        const updatedCatalog = { ...catalog, ...this.catalogDraft };
        const savedCatalog = await this.catalogService.saveCatalog(
          updatedCatalog,
          this.catalogImageFile ?? undefined,
        );
        this.catalog.set(savedCatalog);
        this.catalogs.update((items) =>
          items.map((item) => (item.id === savedCatalog.id ? savedCatalog : item)),
        );
        this.showNotice('Catálogo actualizado');
      } else {
        const newCatalog = await this.catalogService.createCatalog(
          this.catalogDraft,
          this.catalogImageFile ?? undefined,
        );
        this.catalogs.update((items) => [...items, newCatalog]);
        this.catalog.set(newCatalog);
        this.products.set([]);
        this.orders.set([]);
        this.activeSection.set('products');
        this.showNotice('Catálogo creado');
      }
      this.closeCatalogEditor();
    } catch (error: unknown) {
      this.error.set(this.errorMessage(error));
    } finally {
      this.saving.set(false);
    }
  }

  openShareEditor(): void {
    this.error.set('');
    this.shareEmail = '';
    this.shareEditorOpen.set(true);
  }

  async shareCatalog(): Promise<void> {
    const catalog = this.catalog();
    if (!catalog) return;
    this.saving.set(true);
    this.error.set('');
    try {
      const updatedCatalog = await this.catalogService.shareCatalog(catalog, this.shareEmail);
      this.updateCatalog(updatedCatalog);
      this.shareEditorOpen.set(false);
      this.showNotice('Propiedad compartida');
    } catch (error: unknown) {
      this.error.set(this.errorMessage(error));
    } finally {
      this.saving.set(false);
    }
  }

  async removeCoOwner(uid: string, email: string): Promise<void> {
    const catalog = this.catalog();
    if (!catalog) return;
    this.saving.set(true);
    this.error.set('');
    try {
      const updatedCatalog = await this.catalogService.removeCatalogCoOwner(catalog, uid, email);
      this.updateCatalog(updatedCatalog);
      this.showNotice('Propietario compartido eliminado');
    } catch (error: unknown) {
      this.error.set(this.errorMessage(error));
    } finally {
      this.saving.set(false);
    }
  }

  openNewProduct(): void {
    if (!this.catalog() || !this.canEditCatalog()) return;
    this.error.set('');
    this.editingProductId = null;
    this.productDraft = { ...EMPTY_PRODUCT };
    this.productImageFile = null;
    this.setProductImagePreview('');
    this.productEditorOpen.set(true);
  }

  openProductEditor(product: Product): void {
    if (!this.canEditCatalog()) return;
    this.error.set('');
    this.editingProductId = product.id;
    const { id: _id, ...draft } = product;
    this.productDraft = { ...draft };
    this.productImageFile = null;
    this.setProductImagePreview(product.imageUrl);
    this.productEditorOpen.set(true);
  }

  closeProductEditor(): void {
    this.productEditorOpen.set(false);
    this.productImageFile = null;
    this.setProductImagePreview('');
  }

  onProductImageSelected(event: Event): void {
    const file = this.selectedImage(event);
    if (!file) return;
    this.productImageFile = file;
    this.setProductImagePreview(URL.createObjectURL(file));
  }

  async saveProduct(): Promise<void> {
    const catalog = this.catalog();
    if (!catalog) return;
    this.saving.set(true);
    this.error.set('');
    try {
      const product = normalizeProduct({
        ...this.productDraft,
        id: this.editingProductId ?? this.createProductId(this.productDraft.name),
        price: Number(this.productDraft.price),
      });
      const savedProduct = await this.catalogService.saveProduct(
        catalog.id,
        product,
        this.productImageFile ?? undefined,
      );
      const updatedProducts = this.products().filter((item) => item.id !== product.id);
      this.products.set([...updatedProducts, savedProduct]);
      this.closeProductEditor();
      this.showNotice(this.editingProductId ? 'Producto actualizado' : 'Producto agregado');
    } catch (error: unknown) {
      this.error.set(this.errorMessage(error));
    } finally {
      this.saving.set(false);
    }
  }

  setProductSaleType(saleType: 'stock' | 'unique'): void {
    this.productDraft.saleType = saleType;
    if (saleType === 'unique') {
      this.productDraft.stockQuantity = 1;
    }
    this.productDraft.available = this.productDraft.stockQuantity > 0;
  }

  setUniqueAvailability(available: boolean): void {
    this.productDraft.stockQuantity = available ? 1 : 0;
    this.productDraft.available = available;
  }

  productPreviewUrl(product: Product): string {
    const catalog = this.catalog();
    if (!catalog) return this.previewBaseUrl();
    return this.catalogService.buildProductPreviewUrl(
      this.previewBaseUrl(),
      catalog.id,
      product.id,
    );
  }

  openAppSettings(): void {
    this.error.set('');
    this.previewUrlDraft = this.previewBaseUrl();
    this.appSettingsEditorOpen.set(true);
  }

  async saveAppSettings(): Promise<void> {
    this.saving.set(true);
    this.error.set('');
    try {
      const baseUrl = await this.catalogService.saveCatalogPreviewUrl(this.previewUrlDraft);
      this.previewBaseUrl.set(baseUrl);
      this.appSettingsEditorOpen.set(false);
      this.showNotice('URL de vista previa actualizada');
    } catch (error: unknown) {
      this.error.set(this.errorMessage(error));
    } finally {
      this.saving.set(false);
    }
  }

  async deleteProduct(product: Product): Promise<void> {
    const catalog = this.catalog();
    if (!catalog || !this.canEditCatalog()) return;
    if (!window.confirm(`¿Eliminar "${product.name}" del catálogo?`)) return;
    this.error.set('');
    try {
      await this.catalogService.removeProduct(catalog.id, product.id);
      this.products.set(this.products().filter((item) => item.id !== product.id));
      this.showNotice('Producto eliminado');
    } catch (error: unknown) {
      this.error.set(this.errorMessage(error));
    }
  }

  formatPrice(price: number, currency = 'MXN'): string {
    return new Intl.NumberFormat('es-MX', {
      style: 'currency',
      currency,
      maximumFractionDigits: 0,
    }).format(price);
  }

  trackProduct(_index: number, product: Product): string {
    return product.id;
  }

  trackCatalog(_index: number, catalog: Catalog): string {
    return catalog.id;
  }

  private updateCatalog(updatedCatalog: Catalog): void {
    this.catalog.set(updatedCatalog);
    this.catalogs.update((items) =>
      items.map((item) => (item.id === updatedCatalog.id ? updatedCatalog : item)),
    );
  }

  private createProductId(name: string): string {
    const baseId =
      name
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9]+/g, '-') || 'producto';
    const existingIds = new Set(this.products().map((product) => product.id));
    if (!existingIds.has(baseId)) return baseId;
    return `${baseId}-${Date.now().toString(36)}`;
  }

  private showNotice(message: string): void {
    if (this.noticeTimer) clearTimeout(this.noticeTimer);
    this.notice.set(message);
    this.noticeTimer = setTimeout(() => this.notice.set(''), 2800);
  }

  private errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : 'Ocurrió un error inesperado.';
  }

  private selectedImage(event: Event): File | null {
    const input = event.currentTarget;
    if (!(input instanceof HTMLInputElement)) return null;
    const file = input.files?.[0] ?? null;
    if (!file) return null;
    if (!file.type.startsWith('image/')) {
      input.value = '';
      this.error.set('Selecciona un archivo de imagen válido.');
      return null;
    }
    if (file.size > 15 * 1024 * 1024) {
      input.value = '';
      this.error.set('La imagen original debe pesar menos de 15 MB.');
      return null;
    }
    this.error.set('');
    return file;
  }

  private setCatalogImagePreview(url: string): void {
    if (this.catalogImagePreview.startsWith('blob:')) URL.revokeObjectURL(this.catalogImagePreview);
    this.catalogImagePreview = url;
  }

  private setProductImagePreview(url: string): void {
    if (this.productImagePreview.startsWith('blob:')) URL.revokeObjectURL(this.productImagePreview);
    this.productImagePreview = url;
  }
}
