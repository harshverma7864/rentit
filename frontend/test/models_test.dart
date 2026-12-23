import 'package:flutter_test/flutter_test.dart';
import 'package:rentit_app/models/booking_model.dart';
import 'package:rentit_app/models/item_model.dart';
import 'package:rentit_app/models/wallet_model.dart';

void main() {
  test('prices parse whether the API sends text or numbers', () {
    for (final price in ['100.00', 100, 100.0]) {
      expect(ItemModel.fromJson({'pricePerDay': price}).pricePerDay, 100);
      expect(WalletModel.fromJson({'balance': price}).balance, 100);
      expect(BookingModel.fromJson({'totalPrice': price, 'finalPrice': price}).finalPrice, 100);
    }
    expect(ItemModel.fromJson({}).pricePerDay, 0);
  });
}
