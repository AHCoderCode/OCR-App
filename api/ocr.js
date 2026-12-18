
export default {
  async fetch(request) {
    if (request.method !== 'POST') {
      return Response.json(
        { error: 'Only POST requests are supported.' },
        { status: 405 }
      );
    }

    const apiKey = process.env.OCR_SPACE_API_KEY;

    if (!apiKey) {
      return Response.json(
        { error: 'OCR service is not configured.' },
        { status: 500 }
      );
    }

    try {
      const incoming = await request.formData();
      const file = incoming.get('file');

      if (!file || typeof file === 'string') {
        return Response.json(
          { error: 'Please upload an image file.' },
          { status: 400 }
        );
      }

      const allowedTypes = [
        'image/jpeg',
        'image/png',
        'image/gif',
        'image/bmp'
      ];

      if (!allowedTypes.includes(file.type)) {
        return Response.json(
          { error: 'Unsupported image format.' },
          { status: 400 }
        );
      }

      if (file.size > 1024 * 1024) {
        return Response.json(
          { error: 'Image must be 1 MB or smaller.' },
          { status: 413 }
        );
      }

      const outgoing = new FormData();

      outgoing.append('file', file, file.name);
      outgoing.append('language', 'auto');
      outgoing.append('OCREngine', '3');

      // Improve recognition of small and low-resolution text.
      outgoing.append('scale', 'true');

      // Automatically correct image orientation.
      outgoing.append('detectOrientation', 'true');

      const response = await fetch(
        'https://api.ocr.space/parse/image',
        {
          method: 'POST',
          headers: {
            apikey: apiKey
          },
          body: outgoing
        }
      );

      const result = await response.json();

      if (!response.ok || result.IsErroredOnProcessing) {
        const message = Array.isArray(result.ErrorMessage)
          ? result.ErrorMessage.join(' ')
          : result.ErrorMessage || 'OCR processing failed.';

        return Response.json(
          { error: message },
          { status: 502 }
        );
      }

      const text = (result.ParsedResults || [])
        .map((page) => page.ParsedText || '')
        .join('\n\n');

      return Response.json({ text });

    } catch (error) {
      console.error('OCR backend error:', error);

      return Response.json(
        { error: 'The OCR request failed. Please try again.' },
        { status: 500 }
      );
    }
  }
};
