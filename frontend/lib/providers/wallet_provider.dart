import 'package:flutter/material.dart';
import '../models/wallet_model.dart';
import '../services/api_service.dart';

class WalletProvider extends ChangeNotifier {
  final ApiService _api = ApiService();

  WalletModel? _wallet;
  bool _isLoading = false;
  String? _error;

  WalletModel? get wallet => _wallet;
  bool get isLoading => _isLoading;
  String? get error => _error;
  double get balance => _wallet?.balance ?? 0;

  Future<void> fetchWallet() async {
    _isLoading = true;
    notifyListeners();

    try {
      final data = await _api.get('/wallet');
      _wallet = WalletModel.fromJson(data['wallet']);
      _isLoading = false;
      notifyListeners();
    } catch (e) {
      _error = e.toString();
      _isLoading = false;
      notifyListeners();
    }
  }

  /// Starts a Razorpay payment. Returns the checkout details, or null on failure.
  Future<Map<String, dynamic>?> createOrder(double amount) async {
    _error = null;
    try {
      return await _api.post('/wallet/create-order', body: {'amount': amount});
    } catch (e) {
      _error = e.toString();
      notifyListeners();
      return null;
    }
  }

  /// Confirms a finished payment with the server, which then credits the wallet.
  Future<bool> verifyPayment({
    required String orderId,
    required String paymentId,
    required String signature,
  }) async {
    _isLoading = true;
    _error = null;
    notifyListeners();

    try {
      final data = await _api.post('/wallet/verify-payment', body: {
        'razorpay_order_id': orderId,
        'razorpay_payment_id': paymentId,
        'razorpay_signature': signature,
      });
      _wallet = WalletModel.fromJson(data['wallet']);
      _isLoading = false;
      notifyListeners();
      return true;
    } catch (e) {
      _error = e.toString();
      _isLoading = false;
      notifyListeners();
      return false;
    }
  }

  Future<bool> payForBooking(String bookingId) async {
    _isLoading = true;
    _error = null;
    notifyListeners();

    try {
      final data = await _api.post('/wallet/pay', body: {'bookingId': bookingId});
      _wallet = WalletModel.fromJson(data['wallet']);
      _isLoading = false;
      notifyListeners();
      return true;
    } catch (e) {
      _error = e.toString();
      _isLoading = false;
      notifyListeners();
      return false;
    }
  }
}
