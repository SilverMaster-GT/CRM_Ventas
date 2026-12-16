import { ComponentFixture, DeferBlockState, TestBed } from '@angular/core/testing';
import { User } from 'firebase/auth';
import { App } from './app';
import {
  Catalog,
  CatalogOrder,
  Product,
  buildPreviewUrl,
  catalogDocumentId,
  normalizeCatalogTemplate,
  normalizeProduct,
} from './catalog.models';
import { CatalogService } from './catalog.service';

const ADMIN_UID = 'V6lZnrVYS1VBjLvqG1Xybp7yJng2';
const testUser = {
  uid: ADMIN_UID,
  email: 'admin@example.com',
  emailVerified: true,
} as User;

const initialCatalog: Catalog = {
  id: 'coffee',
  name: 'Café de Barrio',
  slogan: 'Tu ritual de cada día.',
  template: 'base',
  description: 'Café de especialidad.',
  coverImageUrl: 'https://example.com/cover.jpg',
  published: true,
  ownerUid: ADMIN_UID,
  ownerEmail: 'admin@example.com',
  coOwnerUids: [],
  coOwnerEmails: [],
  isGeneral: false,
};

const initialProduct: Product = {
  id: 'cafe-de-origen',
  name: 'Café de origen',
  description: 'Grano de altura.',
  imageUrl: 'https://example.com/coffee.jpg',
  price: 285,
  currency: 'MXN',
  saleType: 'stock',
  stockQuantity: 4,
  available: true,
};

const initialOrder: CatalogOrder = {
  id: 'pedido-1',
  catalogId: 'coffee',
  productId: 'cafe-de-origen',
  product: {
    name: 'Café de origen',
    price: 285,
    currency: 'GTQ',
    saleType: 'stock',
  },
  customer: {
    recipientName: 'Cliente de prueba',
    phones: ['+50255551234'],
    deliveryAddress: 'Zona 1, Ciudad de Guatemala',
  },
  status: 'pending_crm_follow_up',
  createdAt: new Date('2025-01-01T12:00:00Z'),
  contacted: false,
  contactedAt: null,
  shippingStatus: 'not_started',
  trackingNumber: '',
  notes: '',
  stockRestored: false,
};

describe('App', () => {
  let catalogs: Catalog[];
  let products: Product[];
  let orders: CatalogOrder[];

  beforeEach(async () => {
    catalogs = [{ ...initialCatalog }];
    products = [{ ...initialProduct }];
    orders = [{ ...initialOrder }];
    const catalogService = {
      administratorUid: ADMIN_UID,
      defaultCatalogPreviewUrl: 'https://catalogoventas.web.app/catalogo/producto',
      watchAuth(_callback: (user: User | null) => void) {
        return () => undefined;
      },
      isAdministrator: (uid: string | undefined) => uid === ADMIN_UID,
      signIn: async () => undefined,
      register: async () => undefined,
      signOut: async () => undefined,
      loadCatalogs: async () => catalogs,
      loadCatalogPreviewUrl: async () => 'https://catalogoventas.web.app/catalogo/producto',
      loadProducts: async () => products,
      loadOrders: async (catalogId: string) => orders.filter((order) => order.catalogId === catalogId),
      saveOrderTracking: async (order: CatalogOrder) => {
        orders = orders.map((item) => (item.id === order.id ? { ...order } : item));
      },
      confirmOrder: async (orderId: string) => {
        orders = orders.map((order) =>
          order.id === orderId ? { ...order, status: 'confirmed' } : order,
        );
      },
      cancelOrderAndRestoreStock: async (orderId: string) => {
        orders = orders.map((order) =>
          order.id === orderId
            ? { ...order, status: 'cancelled', stockRestored: true }
            : order,
        );
        return 5;
      },
      createCatalog: async (
        draft: Omit<Catalog, 'id' | 'ownerUid' | 'ownerEmail' | 'coOwnerUids' | 'coOwnerEmails'>,
      ) => {
        const catalog: Catalog = {
          ...draft,
          id: catalogDocumentId(draft.name),
          ownerUid: ADMIN_UID,
          ownerEmail: 'admin@example.com',
          coOwnerUids: [],
          coOwnerEmails: [],
        };
        catalogs = [...catalogs, catalog];
        return catalog;
      },
      saveCatalog: async () => undefined,
      shareCatalog: async () => initialCatalog,
      removeCatalogCoOwner: async () => initialCatalog,
      saveProduct: async () => undefined,
      removeProduct: async () => undefined,
      saveCatalogPreviewUrl: async (url: string) => url,
      buildProductPreviewUrl: buildPreviewUrl,
    };

    await TestBed.configureTestingModule({
      imports: [App],
      providers: [{ provide: CatalogService, useValue: catalogService }],
    }).compileComponents();
  });

  it('should display and save owner-only order follow-up', async () => {
    const fixture = TestBed.createComponent(App);
    const app = await openOrdersPanel(fixture);

    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('.order-card')?.textContent).toContain('Cliente de prueba');
    expect(compiled.querySelector('.order-phones a')?.getAttribute('href')).toBe('tel:+50255551234');
    expect(app.canManageOrders({ ...initialCatalog, ownerUid: 'other-user', isGeneral: true })).toBe(
      false,
    );
    expect(
      app.canManageOrders({
        ...initialCatalog,
        ownerUid: 'other-user',
        coOwnerUids: [ADMIN_UID],
        isGeneral: true,
      }),
    ).toBe(true);

    app.orders()[0].contacted = true;
    app.orders()[0].notes = 'Cliente confirmó dirección';
    await app.saveOrderTracking(app.orders()[0]);
    expect(orders[0].contacted).toBe(true);
    expect(orders[0].notes).toBe('Cliente confirmó dirección');
  });

  it('should separate orders by shipping stage and show cancelled orders separately', async () => {
    orders = [
      { ...initialOrder, id: 'sin-preparar', product: { ...initialOrder.product, name: 'Sin preparar' } },
      {
        ...initialOrder,
        id: 'preparado',
        status: 'confirmed',
        shippingStatus: 'preparing',
        product: { ...initialOrder.product, name: 'Preparado' },
      },
      {
        ...initialOrder,
        id: 'enviado',
        status: 'confirmed',
        shippingStatus: 'shipped',
        product: { ...initialOrder.product, name: 'Enviado' },
      },
      {
        ...initialOrder,
        id: 'completo',
        status: 'confirmed',
        shippingStatus: 'delivered',
        product: { ...initialOrder.product, name: 'Completo' },
      },
      {
        ...initialOrder,
        id: 'cancelado',
        status: 'cancelled',
        product: { ...initialOrder.product, name: 'Cancelado' },
      },
    ];
    const fixture = TestBed.createComponent(App);
    await openOrdersPanel(fixture);
    const compiled = fixture.nativeElement as HTMLElement;
    const categories = compiled.querySelectorAll<HTMLButtonElement>('.order-category');

    expect(categories[0].getAttribute('aria-pressed')).toBe('true');
    expect(categories[0].textContent).toContain('2');
    expect(categories[1].textContent).toContain('1');
    expect(categories[2].textContent).toContain('1');
    expect(categories[3].textContent).toContain('1');
    expect(compiled.querySelectorAll('.order-card').length).toBe(2);
    expect(compiled.querySelector('.order-card')?.textContent).toContain('Sin preparar');
    expect(
      Array.from(compiled.querySelectorAll('.order-card'))
        .map((card) => card.textContent)
        .join(' '),
    ).not.toContain('Cancelado');

    categories[1].click();
    fixture.detectChanges();
    expect(categories[1].getAttribute('aria-pressed')).toBe('true');
    expect(compiled.querySelectorAll('.order-card').length).toBe(1);
    expect(compiled.querySelector('.order-card')?.textContent).toContain('Enviado');

    categories[2].click();
    fixture.detectChanges();
    expect(compiled.querySelectorAll('.order-card').length).toBe(1);
    expect(compiled.querySelector('.order-card')?.textContent).toContain('Completo');
    expect(compiled.querySelector('.order-card')?.textContent).not.toContain('Cancelado');

    categories[3].click();
    fixture.detectChanges();
    expect(categories[3].getAttribute('aria-pressed')).toBe('true');
    expect(compiled.querySelectorAll('.order-card').length).toBe(1);
    expect(compiled.querySelector('.order-card')?.textContent).toContain('Cancelado');
  });

  it('should render the Firebase-backed catalog dashboard', async () => {
    const fixture = TestBed.createComponent(App);
    await loadDashboard(fixture);
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;

    expect(compiled.querySelector('h1')?.textContent).toContain('Tu catálogo');
    expect(compiled.querySelectorAll('.product-card').length).toBe(1);
    expect(compiled.querySelector('.catalog-nav-link')?.getAttribute('aria-label')).toBe(
      'Café de Barrio',
    );
    expect(compiled.querySelector('.settings-button')?.textContent).toContain('Configuración');
    expect(compiled.querySelector('.preview-action')?.getAttribute('href')).toContain(
      'productId=cafe-de-origen',
    );
  });

  it('should filter products by name and availability', async () => {
    const fixture = TestBed.createComponent(App);
    await loadDashboard(fixture);
    const app = fixture.componentInstance;
    app.statusFilter.set('available');
    app.searchTerm.set('origen');

    expect(app.filteredProducts.map((product) => product.id)).toEqual(['cafe-de-origen']);
  });

  it('should create and select an additional catalog', async () => {
    const fixture = TestBed.createComponent(App);
    await loadDashboard(fixture);
    fixture.detectChanges();
    const app = fixture.componentInstance;
    app.openNewCatalog();
    app.catalogDraft.name = 'Temporada';
    app.catalogDraft.slogan = 'Una colección para disfrutar';
    app.catalogDraft.template = 'bebidas';
    app.catalogDraft.description = 'Colección de temporada';
    app.catalogDraft.coverImageUrl = 'https://example.com/season.jpg';
    await app.saveCatalog();

    expect(app.catalogs().map((catalog) => catalog.name)).toContain('Temporada');
    expect(app.catalog()?.name).toBe('Temporada');
    expect(app.catalog()?.slogan).toBe('Una colección para disfrutar');
    expect(app.catalog()?.template).toBe('bebidas');
    expect(app.catalog()?.id).toBe('temporada');
    expect(app.products()).toEqual([]);
  });

  it('should convert catalog names to stable Firestore document IDs', () => {
    expect(catalogDocumentId('Café de Barrio')).toBe('cafe-de-barrio');
    expect(catalogDocumentId('Colección / Verano')).toBe('coleccion-verano');
  });

  it('should normalize catalog templates and default legacy catalogs to base', () => {
    expect(normalizeCatalogTemplate('bebidas')).toBe('bebidas');
    expect(normalizeCatalogTemplate(undefined)).toBe('base');
    expect(normalizeCatalogTemplate('unknown')).toBe('base');
  });

  it('should request uploaded image files instead of image URLs', async () => {
    const fixture = TestBed.createComponent(App);
    await loadDashboard(fixture);
    fixture.componentInstance.openNewCatalog();
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('#catalog-slogan')).not.toBeNull();
    const templateSelect = compiled.querySelector<HTMLSelectElement>('#catalog-template');
    expect(templateSelect).not.toBeNull();
    expect(templateSelect?.querySelector('option[value="bebidas"]')?.textContent).toBe(
      'Turquesa fresca',
    );
    expect(compiled.querySelector('#catalog-cover')?.getAttribute('type')).toBe('file');
    expect(compiled.querySelector('#catalog-cover')?.getAttribute('accept')).toBe('image/*');
    expect(compiled.querySelector('input[type="url"]')).toBeNull();
    expect(compiled.querySelector('.modal-actions button[type="submit"]')?.hasAttribute('disabled')).toBe(true);
  });

  it('should cap unique items at one and normalize stock quantities', () => {
    expect(normalizeProduct({ ...initialProduct, saleType: 'unique', stockQuantity: 12 }).stockQuantity).toBe(1);
    expect(normalizeProduct({ ...initialProduct, stockQuantity: 4.8 }).stockQuantity).toBe(4);
    expect(normalizeProduct({ ...initialProduct, stockQuantity: 0 }).available).toBe(false);
  });

  it('should include catalog and product identifiers in preview links', () => {
    const url = new URL(
      buildPreviewUrl('https://catalogoventas.web.app/catalogo/producto', 'catalog/1', 'item 2'),
    );

    expect(url.pathname).toBe('/catalogo/producto');
    expect(url.searchParams.get('catalogId')).toBe('catalog/1');
    expect(url.searchParams.get('productId')).toBe('item 2');
  });

  it('should save preview settings from the administrator panel', async () => {
    const fixture = TestBed.createComponent(App);
    await loadDashboard(fixture);
    const app = fixture.componentInstance;
    app.openAppSettings();
    fixture.detectChanges();
    app.previewUrlDraft = 'https://catalogoventas.web.app/catalogo/producto';
    await app.saveAppSettings();

    expect(app.previewBaseUrl()).toBe('https://catalogoventas.web.app/catalogo/producto');
    expect(app.appSettingsEditorOpen()).toBe(false);
  });

  it('should render admin settings outside the share dialog', async () => {
    const fixture = TestBed.createComponent(App);
    await loadDashboard(fixture);
    fixture.componentInstance.openAppSettings();
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('#catalog-preview-url')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('#share-email')).toBeNull();
  });
});

async function loadDashboard(fixture: ComponentFixture<App>): Promise<void> {
  fixture.detectChanges();
  fixture.componentInstance.currentUser.set(testUser);
  await fixture.componentInstance.refreshCatalogs();
  fixture.detectChanges();
}

async function openOrdersPanel(fixture: ComponentFixture<App>): Promise<App> {
  await loadDashboard(fixture);
  const app = fixture.componentInstance;
  await app.openOrders();
  fixture.detectChanges();
  const [ordersBlock] = await fixture.getDeferBlocks();
  await ordersBlock.render(DeferBlockState.Complete);
  fixture.detectChanges();
  return app;
}
