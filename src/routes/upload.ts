import { Router, Request, Response } from 'express';
import upload from '../middleware/upload';
import cloudinary from '../config/cloudinary';

const router = Router();

/**
 * POST /api/upload
 * Upload image or PDF to Cloudinary and return URL
 */
router.post('/', upload.single('file'), async (req: Request, res: Response) => {
  try {
    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: 'No file uploaded',
      });
    }

    const uploadToCloudinary = (fileBuffer: Buffer, mimeType: string): Promise<any> => {
      return new Promise((resolve, reject) => {
        const resourceType = mimeType === 'application/pdf' ? 'raw' : 'image';

        const uploadStream = cloudinary.uploader.upload_stream(
          {
            folder: 'MK_platform', 
          },
          (error, result) => {
            if (error) return reject(error);
            resolve(result);
          }
        );

        uploadStream.end(fileBuffer);
      });
    };

    const cloudinaryResult = await uploadToCloudinary(req.file.buffer, req.file.mimetype);

    res.status(200).json({
      success: true,
      message: 'File uploaded successfully to Cloudinary',
      data: {
        url: cloudinaryResult.secure_url,
        publicId: cloudinaryResult.public_id,
        format: cloudinaryResult.format || 'pdf',
        originalName: req.file.originalname,
      },
    });
  } catch (error: any) {
    console.error('Cloudinary Upload Error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error during file upload',
      error: error.message || error,
    });
  }
});

export default router;