import { Firestore, doc, runTransaction, serverTimestamp } from 'firebase/firestore';

export async function cancelAndRestoreStock(
  firestore: Firestore,
  orderId: string,
): Promise<number> {
  const orderRef = doc(firestore, 'orders', orderId);
  return runTransaction(firestore, async (transaction) => {
    const orderSnapshot = await transaction.get(orderRef);
    if (!orderSnapshot.exists()) throw new Error('No encontramos el pedido.');

    const orderData = orderSnapshot.data();
    if (orderData['status'] !== 'pending_crm_follow_up') {
      throw new Error('Solo puedes devolver a stock un pedido pendiente de confirmación.');
    }

    const catalogId = orderData['catalogId'];
    const productId = orderData['productId'];
    if (typeof catalogId !== 'string' || typeof productId !== 'string') {
      throw new Error('El pedido no contiene un catálogo y producto válidos.');
    }

    const productRef = doc(firestore, 'catalogs', catalogId, 'products', productId);
    const productSnapshot = await transaction.get(productRef);
    if (!productSnapshot.exists()) {
      throw new Error('El producto ya no existe; no se pudo devolver el inventario.');
    }

    const productData = productSnapshot.data();
    const product = orderData['product'];
    const orderSaleType =
      product !== null &&
      typeof product === 'object' &&
      !Array.isArray(product) &&
      (product as Record<string, unknown>)['saleType'] === 'unique'
        ? 'unique'
        : 'stock';
    const currentSaleType = productData['saleType'] === 'unique' ? 'unique' : 'stock';
    if (currentSaleType !== orderSaleType) {
      throw new Error('La modalidad del producto cambió; revisa el inventario antes de devolverlo.');
    }

    const currentQuantity = productData['stockQuantity'];
    if (
      typeof currentQuantity !== 'number' ||
      !Number.isSafeInteger(currentQuantity) ||
      currentQuantity < 0
    ) {
      throw new Error('El inventario actual no es válido; no se pudo devolver el producto.');
    }

    let restoredQuantity: number;
    if (orderSaleType === 'unique') {
      if (currentQuantity !== 0 || productData['lastOrderId'] !== orderId) {
        throw new Error(
          'La pieza única cambió desde este pedido; revisa el inventario antes de devolverla.',
        );
      }
      restoredQuantity = 1;
    } else {
      if (currentQuantity === Number.MAX_SAFE_INTEGER) {
        throw new Error('El inventario llegó a su límite y no se puede incrementar.');
      }
      restoredQuantity = currentQuantity + 1;
    }

    transaction.update(productRef, {
      stockQuantity: restoredQuantity,
      available: true,
      lastOrderId: orderId,
    });
    transaction.update(orderRef, {
      status: 'cancelled',
      stockRestored: true,
      cancelledAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return restoredQuantity;
  });
}
