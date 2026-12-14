import { Injectable } from '@angular/core';
import {
  Auth,
  User,
  createUserWithEmailAndPassword,
  getAuth,
  onAuthStateChanged,
  sendEmailVerification,
  signInWithEmailAndPassword,
  signOut,
} from 'firebase/auth';
import {
  Timestamp,
  Firestore,
  arrayRemove,
  arrayUnion,
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { FirebaseError, getApp, getApps, initializeApp } from 'firebase/app';
import { environment } from '../environments/environment';
import { ImageStorageService } from './image-storage.service';
import {
  CatalogOrder,
  Catalog,
  OrderShippingStatus,
  Product,
  buildPreviewUrl,
  catalogDocumentId,
  normalizeCatalogTemplate,
  normalizeProduct,
} from './catalog.models';

const USER_DIRECTORY_COLLECTION = 'userDirectory';
const PREVIEW_SETTINGS_PATH = ['appSettings', 'catalogPreview'] as const;

interface UserDirectoryEntry {
  uid: string;
  email: string;
}

@Injectable({ providedIn: 'root' })
export class CatalogService {
  readonly auth: Auth;
  private readonly firestore: Firestore;
  readonly administratorUid = environment.administratorUid;
  readonly defaultCatalogPreviewUrl = environment.catalogPreviewDefaultUrl;

  constructor(private readonly imageStorage: ImageStorageService) {
    const requiredConfig = [
      environment.firebase.apiKey,
      environment.firebase.authDomain,
      environment.firebase.projectId,
      environment.firebase.appId,
    ];
    if (requiredConfig.some((value) => !value)) {
      throw new Error('Configura Firebase antes de iniciar el CRM.');
    }

    const app = getApps().length ? getApp() : initializeApp(environment.firebase);
    this.auth = getAuth(app);
    this.firestore = getFirestore(app);
  }

  watchAuth(callback: (user: User | null) => void): () => void {
    return onAuthStateChanged(this.auth, (user) => {
      callback(user?.emailVerified ? user : null);
    });
  }

  isAdministrator(uid: string | undefined): boolean {
    return Boolean(uid && uid === this.administratorUid);
  }

  async signIn(email: string, password: string): Promise<void> {
    const credential = await signInWithEmailAndPassword(
      this.auth,
      email.trim().toLocaleLowerCase('en-US'),
      password,
    );
    if (!credential.user.emailVerified) {
      await sendEmailVerification(credential.user);
      await signOut(this.auth);
      throw new Error('Verifica tu correo. Te enviamos un nuevo enlace de confirmación.');
    }
    await this.ensureUserDirectory(credential.user);
  }

  async register(email: string, password: string): Promise<void> {
    const normalizedEmail = email.trim().toLocaleLowerCase('en-US');
    const credential = await createUserWithEmailAndPassword(
      this.auth,
      normalizedEmail,
      password,
    );
    await sendEmailVerification(credential.user);
    await signOut(this.auth);
  }

  async signOut(): Promise<void> {
    await signOut(this.auth);
  }

  async loadCatalogs(): Promise<Catalog[]> {
    const user = this.requireUser();
    const catalogCollection = collection(this.firestore, 'catalogs');
    const snapshots = await Promise.all([
      getDocs(query(catalogCollection, where('ownerUid', '==', user.uid))),
      getDocs(query(catalogCollection, where('coOwnerUids', 'array-contains', user.uid))),
      getDocs(query(catalogCollection, where('isGeneral', '==', true))),
    ]);
    const uniqueCatalogs = new Map<string, Catalog>();
    for (const snapshot of snapshots) {
      for (const item of snapshot.docs) {
        uniqueCatalogs.set(item.id, this.readCatalog(item.id, item.data()));
      }
    }
    return [...uniqueCatalogs.values()].sort((a, b) => a.name.localeCompare(b.name));
  }

  async loadProducts(catalogId: string): Promise<Product[]> {
    const snapshot = await getDocs(
      collection(this.firestore, 'catalogs', catalogId, 'products'),
    );
    return snapshot.docs.map((product) =>
      this.readProduct(product.id, product.data() as Record<string, unknown>),
    );
  }

  async loadOrders(catalogId: string): Promise<CatalogOrder[]> {
    this.requireUser();
    const snapshot = await getDocs(
      query(collection(this.firestore, 'orders'), where('catalogId', '==', catalogId)),
    );
    return snapshot.docs
      .map((order) => this.readOrder(order.id, order.data()))
      .sort((a, b) => (b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0));
  }

  async saveOrderTracking(order: CatalogOrder): Promise<void> {
    this.requireUser();
    if (order.status === 'cancelled') {
      throw new Error('No puedes modificar el seguimiento de un pedido cancelado.');
    }
    await updateDoc(doc(this.firestore, 'orders', order.id), {
      contacted: order.contacted,
      contactedAt: order.contacted ? (order.contactedAt ?? serverTimestamp()) : null,
      shippingStatus: order.shippingStatus,
      trackingNumber: order.trackingNumber.trim(),
      notes: order.notes.trim(),
      updatedAt: serverTimestamp(),
    });
  }

  async confirmOrder(orderId: string): Promise<void> {
    this.requireUser();
    await updateDoc(doc(this.firestore, 'orders', orderId), {
      status: 'confirmed',
      confirmedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  async cancelOrderAndRestoreStock(orderId: string): Promise<number> {
    this.requireUser();
    const { cancelAndRestoreStock } = await import('./order-stock.service');
    return cancelAndRestoreStock(this.firestore, orderId);
  }

  async createCatalog(
    catalog: Omit<Catalog, 'id' | 'ownerUid' | 'ownerEmail' | 'coOwnerUids' | 'coOwnerEmails'>,
    coverImage?: File,
  ): Promise<Catalog> {
    const user = this.requireUser();
    const catalogId = catalogDocumentId(catalog.name);
    const existingCatalogs = await this.loadCatalogs();
    if (existingCatalogs.some((item) => item.id === catalogId)) {
      throw new Error(
        `Ya tienes un catálogo con el identificador "${catalogId}". Elige otro nombre para que su dirección sea única.`,
      );
    }

    const catalogRef = doc(this.firestore, 'catalogs', catalogId);
    const coverImageUrl = coverImage
      ? await this.uploadImage(
          coverImage,
          `${user.uid}/catalogs/${catalogId}/cover`,
        )
      : catalog.coverImageUrl;
    if (!coverImageUrl) throw new Error('Selecciona una imagen de portada para el catálogo.');
    const newCatalog: Catalog = {
      ...catalog,
      coverImageUrl,
      id: catalogId,
      ownerUid: user.uid,
      ownerEmail: user.email ?? '',
      coOwnerUids: [],
      coOwnerEmails: [],
    };
    try {
      await setDoc(catalogRef, this.catalogData(newCatalog));
    } catch (error: unknown) {
      if (error instanceof FirebaseError && error.code === 'permission-denied') {
        throw new Error(
          `No se pudo crear "${catalogId}". Ese identificador puede pertenecer a otro catálogo; elige otro nombre o revisa las reglas de Firestore.`,
        );
      }
      throw error;
    }
    return newCatalog;
  }

  async saveCatalog(catalog: Catalog, coverImage?: File): Promise<Catalog> {
    const updatedCatalog = coverImage
      ? {
          ...catalog,
          coverImageUrl: await this.uploadImage(
            coverImage,
            `${this.requireUser().uid}/catalogs/${catalog.id}/cover`,
          ),
        }
      : catalog;
    if (!updatedCatalog.coverImageUrl) {
      throw new Error('Selecciona una imagen de portada para el catálogo.');
    }
    await updateDoc(
      doc(this.firestore, 'catalogs', catalog.id),
      { ...this.catalogData(updatedCatalog), templates: deleteField() },
    );
    return updatedCatalog;
  }

  async shareCatalog(catalog: Catalog, email: string): Promise<Catalog> {
    const normalizedEmail = email.trim().toLocaleLowerCase('en-US');
    if (!normalizedEmail) throw new Error('Escribe el correo del usuario que deseas agregar.');

    const directoryId = await this.emailDirectoryId(normalizedEmail);
    const userSnapshot = await getDoc(
      doc(this.firestore, USER_DIRECTORY_COLLECTION, directoryId),
    );
    if (!userSnapshot.exists()) {
      throw new Error('No encontramos una cuenta registrada con ese correo.');
    }
    const collaborator = userSnapshot.data() as UserDirectoryEntry;
    if (collaborator.email.trim().toLocaleLowerCase('en-US') !== normalizedEmail) {
      throw new Error('No encontramos una cuenta registrada con ese correo.');
    }
    if (collaborator.uid === catalog.ownerUid || catalog.coOwnerUids.includes(collaborator.uid)) {
      throw new Error('Ese usuario ya es propietario de este catálogo.');
    }
    const updatedCatalog: Catalog = {
      ...catalog,
      coOwnerUids: [...catalog.coOwnerUids, collaborator.uid],
      coOwnerEmails: [...catalog.coOwnerEmails, collaborator.email],
    };
    await updateDoc(doc(this.firestore, 'catalogs', catalog.id), {
      coOwnerUids: arrayUnion(collaborator.uid),
      coOwnerEmails: arrayUnion(collaborator.email),
    });
    return updatedCatalog;
  }

  async removeCatalogCoOwner(catalog: Catalog, uid: string, email: string): Promise<Catalog> {
    await updateDoc(doc(this.firestore, 'catalogs', catalog.id), {
      coOwnerUids: arrayRemove(uid),
      coOwnerEmails: arrayRemove(email),
    });
    return {
      ...catalog,
      coOwnerUids: catalog.coOwnerUids.filter((item) => item !== uid),
      coOwnerEmails: catalog.coOwnerEmails.filter((item) => item !== email),
    };
  }

  async saveProduct(
    catalogId: string,
    product: Product,
    imageFile?: File,
  ): Promise<Product> {
    const user = this.requireUser();
    const normalizedProduct = normalizeProduct({
      ...product,
      imageUrl: imageFile
        ? await this.uploadImage(
            imageFile,
            `${user.uid}/catalogs/${catalogId}/products/${product.id}`,
          )
        : product.imageUrl,
    });
    if (!normalizedProduct.imageUrl) {
      throw new Error('Selecciona una imagen para el producto.');
    }
    const { id, ...data } = normalizedProduct;
    await setDoc(
      doc(this.firestore, 'catalogs', catalogId, 'products', id),
      data,
    );
    return normalizedProduct;
  }

  async removeProduct(catalogId: string, productId: string): Promise<void> {
    await deleteDoc(doc(this.firestore, 'catalogs', catalogId, 'products', productId));
  }

  async loadCatalogPreviewUrl(): Promise<string> {
    const settings = await getDoc(doc(this.firestore, ...PREVIEW_SETTINGS_PATH));
    const value = settings.exists()
      ? settings.data()['baseUrl']
      : this.defaultCatalogPreviewUrl;
    return this.validatePreviewBaseUrl(value);
  }

  async saveCatalogPreviewUrl(baseUrl: string): Promise<string> {
    const validatedUrl = this.validatePreviewBaseUrl(baseUrl);
    const user = this.requireUser();
    await setDoc(doc(this.firestore, ...PREVIEW_SETTINGS_PATH), {
      baseUrl: validatedUrl,
      updatedBy: user.uid,
      updatedAt: serverTimestamp(),
    });
    return validatedUrl;
  }

  buildProductPreviewUrl(baseUrl: string, catalogId: string, productId: string): string {
    return buildPreviewUrl(baseUrl, catalogId, productId);
  }

  private validatePreviewBaseUrl(value: unknown): string {
    if (typeof value !== 'string' || !value.trim()) {
      throw new Error('La URL de vista previa no está configurada correctamente.');
    }
    let url: URL;
    try {
      url = new URL(value.trim());
    } catch {
      throw new Error('Escribe una URL válida para la aplicación de catálogo.');
    }
    if (url.protocol !== 'https:' || url.username || url.password) {
      throw new Error('La URL debe usar HTTPS y no incluir credenciales.');
    }
    return url.toString();
  }

  private readCatalog(id: string, data: Record<string, unknown>): Catalog {
    return {
      id,
      name: String(data['name'] ?? ''),
      slogan: String(data['slogan'] ?? ''),
      template: normalizeCatalogTemplate(data['template'] ?? data['templates']),
      description: String(data['description'] ?? ''),
      coverImageUrl: String(data['coverImageUrl'] ?? ''),
      published: data['published'] === true,
      ownerUid: String(data['ownerUid'] ?? ''),
      ownerEmail: String(data['ownerEmail'] ?? ''),
      coOwnerUids: Array.isArray(data['coOwnerUids']) ? data['coOwnerUids'].map(String) : [],
      coOwnerEmails: Array.isArray(data['coOwnerEmails'])
        ? data['coOwnerEmails'].map(String)
        : [],
      isGeneral: data['isGeneral'] === true,
    };
  }

  private readProduct(id: string, data: Record<string, unknown>): Product {
    const legacyAvailable = data['available'] !== false;
    const saleType = data['saleType'] === 'unique' ? 'unique' : 'stock';
    const stockQuantity =
      typeof data['stockQuantity'] === 'number'
        ? data['stockQuantity']
        : legacyAvailable ? 1 : 0;
    return normalizeProduct({
      id,
      name: String(data['name'] ?? ''),
      description: String(data['description'] ?? ''),
      imageUrl: String(data['imageUrl'] ?? ''),
      price: Number(data['price'] ?? 0),
      currency: String(data['currency'] ?? 'MXN'),
      saleType,
      stockQuantity,
      available: legacyAvailable,
    });
  }

  private readOrder(id: string, data: Record<string, unknown>): CatalogOrder {
    const product = this.objectValue(data['product']);
    const customer = this.objectValue(data['customer']);
    const status = data['status'];
    const phones = Array.isArray(customer['phones'])
      ? customer['phones'].filter((phone): phone is string => typeof phone === 'string')
      : [];
    return {
      id,
      catalogId: String(data['catalogId'] ?? ''),
      productId: String(data['productId'] ?? ''),
      product: {
        name: String(product['name'] ?? ''),
        price:
          typeof product['price'] === 'number' && Number.isFinite(product['price'])
            ? product['price']
            : 0,
        currency: String(product['currency'] ?? 'MXN'),
        saleType: product['saleType'] === 'unique' ? 'unique' : 'stock',
      },
      customer: {
        recipientName: String(customer['recipientName'] ?? ''),
        phones,
        deliveryAddress: String(customer['deliveryAddress'] ?? ''),
      },
      status:
        status === 'pending_crm_follow_up' || status === 'confirmed' || status === 'cancelled'
          ? status
          : 'unknown',
      createdAt: this.readTimestamp(data['createdAt']),
      contacted: data['contacted'] === true,
      contactedAt: this.readTimestamp(data['contactedAt']),
      shippingStatus: this.readShippingStatus(data['shippingStatus']),
      trackingNumber: String(data['trackingNumber'] ?? ''),
      notes: String(data['notes'] ?? ''),
      stockRestored: data['stockRestored'] === true,
    };
  }

  private objectValue(value: unknown): Record<string, unknown> {
    return value !== null && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  }

  private readTimestamp(value: unknown): Date | null {
    if (value instanceof Timestamp) return value.toDate();
    return value instanceof Date ? value : null;
  }

  private readShippingStatus(value: unknown): OrderShippingStatus {
    return value === 'preparing' || value === 'shipped' || value === 'delivered'
      ? value
      : 'not_started';
  }

  private catalogData(catalog: Catalog): Omit<Catalog, 'id'> {
    const { id: _id, ...data } = catalog;
    return data;
  }

  private requireUser(): User {
    const user = this.auth.currentUser;
    if (!user?.emailVerified) throw new Error('Inicia sesión con un correo verificado.');
    return user;
  }

  private async ensureUserDirectory(user: User): Promise<void> {
    if (!user.email) return;
    const email = user.email;
    const directoryId = await this.emailDirectoryId(email.trim().toLocaleLowerCase('en-US'));
    const directoryRef = doc(this.firestore, USER_DIRECTORY_COLLECTION, directoryId);
    if (!(await getDoc(directoryRef)).exists()) {
      await setDoc(directoryRef, { uid: user.uid, email });
    }
  }

  private async emailDirectoryId(email: string): Promise<string> {
    const bytes = new TextEncoder().encode(email);
    const hash = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('');
  }

  private async uploadImage(file: File, path: string): Promise<string> {
    const user = this.requireUser();
    const idToken = await user.getIdToken(true);
    return this.imageStorage.upload(file, path, idToken);
  }
}
