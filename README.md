# CRM Ventas

CRM Angular conectado directamente a Firebase Authentication y Cloud Firestore. No incluye almacenamiento local ni datos de prueba: requiere una configuración Firebase válida y una cuenta autenticada con correo verificado.

## Desarrollo

```bash
npm install
npm start
```

La app usa la configuración de `src/environments/environment.ts`. Authentication debe tener habilitado el proveedor **Correo electrónico/contraseña**. Las cuentas nuevas verifican su correo antes de iniciar sesión.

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

`appSettings/catalogPreview.baseUrl` guarda la URL base de la app secundaria. De forma inicial se usa `https://catalogoventas.web.app/catalogo/producto`. Cada enlace de vista previa abre esa ruta con los parámetros `catalogId` y `productId`.

Antes de publicar las reglas, migra cada catálogo existente para agregar `ownerUid` con el UID de su propietario, `ownerEmail`, `coOwnerUids: []`, `coOwnerEmails: []` e `isGeneral` (`false` para privado o `true` para general). Los productos existentes sin `saleType` se interpretan como productos por stock y reciben una unidad si `available` es verdadero, o cero si es falso; corrige las cantidades reales antes de usarlos.

## Firebase Hosting

```bash
npm run build
firebase deploy --only hosting
```
