import { CommonModule } from '@angular/common';
import { Component, EventEmitter, Input, Output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CatalogOrder } from './catalog.models';

@Component({
  imports: [CommonModule, FormsModule],
  selector: 'app-orders-panel',
  styleUrl: './orders-panel.scss',
  templateUrl: './orders-panel.html',
})
export class OrdersPanel {
  @Input() orders: CatalogOrder[] = [];
  @Input() loading = false;
  @Input() savingOrderId: string | null = null;
  selectedCategory: 'pending' | 'shipped' | 'completed' | 'cancelled' = 'pending';
  @Output() readonly refresh = new EventEmitter<void>();
  @Output() readonly saveTracking = new EventEmitter<CatalogOrder>();
  @Output() readonly confirmSale = new EventEmitter<CatalogOrder>();
  @Output() readonly returnToStock = new EventEmitter<CatalogOrder>();

  get activeOrders(): CatalogOrder[] {
    return this.orders.filter((order) => order.status !== 'cancelled');
  }

  get pendingOrders(): CatalogOrder[] {
    return this.activeOrders.filter(
      (order) =>
        order.shippingStatus === 'not_started' || order.shippingStatus === 'preparing',
    );
  }

  get shippedOrders(): CatalogOrder[] {
    return this.activeOrders.filter((order) => order.shippingStatus === 'shipped');
  }

  get completedOrders(): CatalogOrder[] {
    return this.activeOrders.filter((order) => order.shippingStatus === 'delivered');
  }

  get cancelledOrders(): CatalogOrder[] {
    return this.orders.filter((order) => order.status === 'cancelled');
  }

  get filteredOrders(): CatalogOrder[] {
    if (this.selectedCategory === 'cancelled') return this.cancelledOrders;
    if (this.selectedCategory === 'shipped') return this.shippedOrders;
    if (this.selectedCategory === 'completed') return this.completedOrders;
    return this.pendingOrders;
  }

  get emptyCategoryMessage(): string {
    if (this.selectedCategory === 'cancelled') return 'No hay pedidos cancelados.';
    if (this.selectedCategory === 'shipped') return 'No hay pedidos enviados.';
    if (this.selectedCategory === 'completed') return 'No hay pedidos completos.';
    return 'No hay pedidos pendientes.';
  }

  formatPrice(price: number, currency: string): string {
    return new Intl.NumberFormat('es-MX', {
      style: 'currency',
      currency,
      maximumFractionDigits: 0,
    }).format(price);
  }

  trackOrder(_index: number, order: CatalogOrder): string {
    return order.id;
  }

  orderStatusLabel(status: CatalogOrder['status']): string {
    if (status === 'pending_crm_follow_up') return 'Pendiente de confirmación';
    if (status === 'confirmed') return 'Venta confirmada';
    if (status === 'cancelled') return 'Cancelado · stock devuelto';
    return 'Estado desconocido';
  }
}
