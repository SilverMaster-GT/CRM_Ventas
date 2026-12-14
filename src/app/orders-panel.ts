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
  @Output() readonly refresh = new EventEmitter<void>();
  @Output() readonly saveTracking = new EventEmitter<CatalogOrder>();
  @Output() readonly confirmSale = new EventEmitter<CatalogOrder>();
  @Output() readonly returnToStock = new EventEmitter<CatalogOrder>();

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
