import { ComponentFixture, TestBed } from '@angular/core/testing';
import { User } from 'firebase/auth';
import { App } from './app';
import { Catalog, Product, buildPreviewUrl, normalizeProduct } from './catalog.models';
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

describe('App', () => {
  let catalogs: Catalog[];
  let products: Product[];

  beforeEach(async () => {
    catalogs = [{ ...initialCatalog }];
    products = [{ ...initialProduct }];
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
      createCatalog: async (
        draft: Omit<Catalog, 'id' | 'ownerUid' | 'ownerEmail' | 'coOwnerUids' | 'coOwnerEmails'>,
      ) => {
        const catalog: Catalog = {
          ...draft,
          id: 'seasonal',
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

  it('should render the Firebase-backed catalog dashboard', async () => {
    const fixture = TestBed.createComponent(App);
    await loadDashboard(fixture);
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;

    expect(compiled.querySelector('h1')?.textContent).toContain('Tu catálogo');
    expect(compiled.querySelectorAll('.product-card').length).toBe(1);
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
    app.catalogDraft.description = 'Colección de temporada';
    app.catalogDraft.coverImageUrl = 'https://example.com/season.jpg';
    await app.saveCatalog();

    expect(app.catalogs().map((catalog) => catalog.name)).toContain('Temporada');
    expect(app.catalog()?.name).toBe('Temporada');
    expect(app.products()).toEqual([]);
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
    app.previewUrlDraft = 'https://catalogoventas.web.app/catalogo/producto';
    await app.saveAppSettings();

    expect(app.previewBaseUrl()).toBe('https://catalogoventas.web.app/catalogo/producto');
    expect(app.appSettingsEditorOpen()).toBe(false);
  });
});

async function loadDashboard(fixture: ComponentFixture<App>): Promise<void> {
  fixture.detectChanges();
  fixture.componentInstance.currentUser.set(testUser);
  await fixture.componentInstance.refreshCatalogs();
  fixture.detectChanges();
}
