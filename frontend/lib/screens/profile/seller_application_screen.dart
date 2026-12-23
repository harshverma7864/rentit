import 'dart:io';
import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';
import 'package:provider/provider.dart';
import '../../providers/auth_provider.dart';
import '../../theme/app_theme.dart';
import '../../widgets/glass_widgets.dart';

/// Seller verification: shows the application status, or collects ID photos.
class SellerApplicationScreen extends StatefulWidget {
  const SellerApplicationScreen({super.key});

  @override
  State<SellerApplicationScreen> createState() => _SellerApplicationScreenState();
}

class _SellerApplicationScreenState extends State<SellerApplicationScreen> {
  static const _labels = ['Aadhaar card (front)', 'Aadhaar card (back)', 'PAN card (front)', 'PAN card (back)'];

  final List<String?> _paths = List.filled(4, null);
  Map<String, dynamic>? _application;
  bool _loading = true;
  bool _submitting = false;
  String? _loadError;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final application = await context.read<AuthProvider>().fetchSellerApplication();
      if (!mounted) return;
      setState(() {
        _application = application;
        _loadError = null;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _loadError = e.toString();
        _loading = false;
      });
    }
  }

  Future<void> _pick(int index) async {
    final image = await ImagePicker().pickImage(
      source: ImageSource.gallery,
      maxWidth: 1400,
      maxHeight: 1400,
      imageQuality: 75,
    );
    if (image != null && mounted) setState(() => _paths[index] = image.path);
  }

  Future<void> _submit() async {
    setState(() => _submitting = true);
    final auth = context.read<AuthProvider>();
    final success = await auth.submitSellerApplication(_paths.whereType<String>().toList());
    if (!mounted) return;
    setState(() => _submitting = false);
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text(success ? 'Application sent for review' : auth.error ?? 'Could not send the application'),
        backgroundColor: success ? AppTheme.success : AppTheme.error,
      ),
    );
    if (success) _load();
  }

  @override
  Widget build(BuildContext context) {
    final status = _application?['status'] as String?;
    return Scaffold(
      backgroundColor: AppTheme.primaryDark,
      appBar: AppBar(title: const Text('Become a Seller')),
      body: _loading
          ? Center(child: CircularProgressIndicator(color: AppTheme.accentCyan))
          : _loadError != null
              ? _message(Icons.wifi_off_rounded, 'Could not load your application', _loadError!)
              : status == 'pending'
                  ? _message(Icons.hourglass_top_rounded, 'Under review',
                      'We are checking your documents. You will get a notification when it is done.')
                  : status == 'approved'
                      ? _message(Icons.verified_rounded, 'You are a verified seller', 'You can now list items for rent.')
                      : _form(status == 'rejected' ? (_application?['rejectionReason'] ?? '').toString() : null),
    );
  }

  Widget _message(IconData icon, String title, String body) {
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(32),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(icon, size: 56, color: AppTheme.accentCyan),
            const SizedBox(height: 16),
            Text(title,
                textAlign: TextAlign.center,
                style: TextStyle(fontSize: 20, fontWeight: FontWeight.w600, color: AppTheme.textPrimary)),
            const SizedBox(height: 8),
            Text(body, textAlign: TextAlign.center, style: TextStyle(color: AppTheme.textSecondary)),
          ],
        ),
      ),
    );
  }

  Widget _form(String? rejection) {
    return ListView(
      padding: const EdgeInsets.all(20),
      children: [
        if (rejection != null) ...[
          Text('Your last application was not approved${rejection.isEmpty ? '.' : ': $rejection'}',
              style: TextStyle(color: AppTheme.error)),
          const SizedBox(height: 16),
        ],
        Text(
          'To list items, we need to check your identity. Your documents are stored encrypted and only our review team can open them.',
          style: TextStyle(color: AppTheme.textSecondary, height: 1.5),
        ),
        const SizedBox(height: 20),
        for (var i = 0; i < _labels.length; i++) _slot(i),
        const SizedBox(height: 12),
        GlassButton(
          text: 'Submit for review',
          isLoading: _submitting,
          onPressed: _paths.every((p) => p != null) ? _submit : null,
        ),
      ],
    );
  }

  Widget _slot(int i) {
    final path = _paths[i];
    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: InkWell(
        onTap: () => _pick(i),
        borderRadius: BorderRadius.circular(16),
        child: Container(
          padding: const EdgeInsets.all(12),
          decoration: GlassDecoration.subtle,
          child: Row(
            children: [
              ClipRRect(
                borderRadius: BorderRadius.circular(10),
                child: SizedBox(
                  width: 72,
                  height: 48,
                  child: path == null
                      ? Icon(Icons.add_a_photo_outlined, color: AppTheme.accentCyan)
                      : Image.file(File(path), fit: BoxFit.cover),
                ),
              ),
              const SizedBox(width: 14),
              Expanded(child: Text(_labels[i], style: TextStyle(color: AppTheme.textPrimary))),
              Icon(path == null ? Icons.chevron_right_rounded : Icons.check_circle_rounded,
                  color: path == null ? AppTheme.textHint : AppTheme.success),
            ],
          ),
        ),
      ),
    );
  }
}
