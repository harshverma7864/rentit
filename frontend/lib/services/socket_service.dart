import 'package:socket_io_client/socket_io_client.dart' as io;
import 'api_service.dart';

/// Real-time events. Vercel cannot hold socket connections, so there the app
/// relies on polling (see MainNavScreen and ChatDetailScreen) and this does nothing.
class SocketService {
  io.Socket? _socket;
  Function(dynamic)? onNotification;

  void connect(String token) {
    final origin = Uri.parse(ApiService.baseUrl).origin;
    if (origin.endsWith('.vercel.app')) return;

    disconnect();
    _socket = io.io(origin, <String, dynamic>{
      'transports': ['websocket'],
      'autoConnect': false,
      'forceNew': true,
      'auth': {'token': token},
    });
    _socket!.on('notification', (data) => onNotification?.call(data));
    _socket!.connect();
  }

  void disconnect() {
    _socket?.dispose();
    _socket = null;
  }
}
