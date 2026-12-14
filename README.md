# CRM Ventas

CRM Angular conectado directamente a Firebase Authentication y Cloud Firestore. No incluye almacenamiento local ni datos de prueba: requiere una configuración Firebase válida y una cuenta autenticada con correo verificado.

## Desarrollo

```bash
npm install
npm start
```

La app usa la configuración de `src/environments/environment.ts`. Authentication debe tener habilitado el proveedor **Correo electrónico/contraseña**. Las cuentas nuevas verifican su correo antes de iniciar sesión.

## Imágenes en Supabase Storage

Las portadas y fotos de productos se seleccionan desde el dispositivo. Antes de transferirlas, el navegador las redimensiona a un máximo de 1600 px y las convierte a WebP con compresión; usa JPEG si el navegador no puede codificar WebP. El archivo de origen debe pesar menos de 15 MB.

Configura `supabase.url`, `supabase.anonKey` y `supabase.bucket` en `src/environments/environment.ts`. Usa la URL del proyecto y su clave pública (publishable/anon), nunca una `service_role` key. Crea el bucket configurado como **público** para que las imágenes de los catálogos sean visibles sin iniciar sesión.

En Supabase, habilita Firebase como proveedor de autenticación de terceros e indica el project ID `test1-d6268`. Así Storage valida el ID token de Firebase enviado por la app. Crea estas políticas para que cada usuario autenticado solo pueda cargar o reemplazar objetos dentro de su propia carpeta UID:

Supabase también requiere que cada usuario de Firebase tenga el custom claim `role: 'authenticated'` para que coincida con las políticas `to authenticated`. Asígnalo de forma confiable con Firebase Admin SDK o una Cloud Function; nunca desde el cliente. La app fuerza la renovación del ID token al subir para incluir claims recién asignados. Si Storage responde que el parámetro JWT `alg` no está permitido, confirma primero que la integración Firebase está habilitada en **Authentication → Third-party Auth** y vinculada al proyecto `test1-d6268`. Consulta la [guía oficial de Supabase para Firebase Auth](https://supabase.com/docs/guides/auth/third-party/firebase-auth).

```sql
create policy "Public can read CRM images"
on storage.objects for select
using (bucket_id = 'crm-images');

create policy "Firebase users upload to their folder"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'crm-images'
  and (storage.foldername(name))[1] = (auth.jwt() ->> 'sub')
);

create policy "Firebase users update their images"
on storage.objects for update to authenticated
using (
  bucket_id = 'crm-images'
  and (storage.foldername(name))[1] = (auth.jwt() ->> 'sub')
)
with check (
  bucket_id = 'crm-images'
  and (storage.foldername(name))[1] = (auth.jwt() ->> 'sub')
);
```

Si cambias el nombre de bucket, actualiza tanto `supabase.bucket` como las políticas SQL. La app conserva URLs de imagen existentes; al editar un catálogo o producto puedes seleccionar una imagen nueva para reemplazarla.

## Acceso de administrador

`environment.administratorUid` y `firestore.rules` identifican al administrador inicial por UID: el usuario que se proporcionó para esta instalación. El administrador puede cambiar la URL de la segunda app desde **Configuración del catálogo**. La autorización se valida en las reglas de Firestore; ocultar el botón en la interfaz no es la única protección.

## Firestore

Publica las reglas con Firebase CLI:

```bash
npm install -g firebase-tools
firebase login
firebase use --add
firebase deploy --only firestore:rules
```

Las reglas requieren Authentication con correo verificado. Propietarios y propietarios compartidos pueden editar catálogos privados; cualquier usuario autenticado puede editar los catálogos generales. El UID de administrador puede modificar la URL del catálogo. La colección `userDirectory` solo permite búsquedas directas de usuarios autenticados para compartir catálogos; no permite listar correos.

Estructura principal:

```text
catalogs/{catalogId}
catalogs/{catalogId}/products/{productId}
userDirectory/{sha256-del-correo-normalizado}
appSettings/catalogPreview
```

Los nuevos catálogos usan como ID de documento el nombre normalizado: por ejemplo, `Café de Barrio` se guarda en `catalogs/cafe-de-barrio`. Se quitan acentos y caracteres especiales y los espacios se convierten en guiones. Si ya existe un catálogo visible con ese ID, la creación pide elegir otro nombre. Cambiar el nombre visible al editar no altera el ID; los IDs de catálogos existentes tampoco se renombrarán automáticamente, para no romper sus productos, imágenes ni enlaces compartidos.

`appSettings/catalogPreview.baseUrl` guarda la URL base de la app secundaria. De forma inicial se usa `https://catalogoventas.web.app/catalogo/producto`. Cada enlace de vista previa abre esa ruta con los parámetros `catalogId` y `productId`.

Antes de publicar las reglas, migra cada catálogo existente para agregar `ownerUid` con el UID de su propietario, `ownerEmail`, `coOwnerUids: []`, `coOwnerEmails: []` e `isGeneral` (`false` para privado o `true` para general). Los productos existentes sin `saleType` se interpretan como productos por stock y reciben una unidad si `available` es verdadero, o cero si es falso; corrige las cantidades reales antes de usarlos.

## Firebase Hosting

```bash
npm run build
firebase deploy --only hosting
```
