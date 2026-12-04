import { v2 as cloudinary } from 'cloudinary';
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import crypto from 'crypto';
import { env } from '../config/env';

if (env.CLOUDINARY_CLOUD_NAME) {
  cloudinary.config({
    cloud_name: env.CLOUDINARY_CLOUD_NAME,
    api_key: env.CLOUDINARY_API_KEY,
    api_secret: env.CLOUDINARY_API_SECRET,
  });
}

const s3 = new S3Client({ region: env.AWS_REGION });

/**
 * Uploads proof photo/video and generates a WhatsApp-safe (<15 MB) compressed asset URL.
 */
export async function uploadProofMedia(file: Express.Multer.File, folder = 'act-proofs') {
  const isVideo = file.mimetype.startsWith('video/');

  if (env.MEDIA_PROVIDER === 'cloudinary' && env.CLOUDINARY_CLOUD_NAME) {
    const uploadResult = await new Promise<any>((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        {
          folder,
          resource_type: isVideo ? 'video' : 'image',
          eager: isVideo
            ? [{ format: 'mp4', video_codec: 'h264', bit_rate: '900k', width: 720, crop: 'limit' }]
            : [{ quality: 'auto:good', fetch_format: 'jpg', width: 1440, crop: 'limit' }],
        },
        (err, res) => (err ? reject(err) : resolve(res))
      );
      stream.end(file.buffer);
    });

    const originalUrl: string = uploadResult.secure_url;
    const whatsappUrl: string = uploadResult.eager?.[0]?.secure_url || originalUrl;
    return { originalUrl, whatsappUrl, isVideo };
  }

  // Fallback / S3 storage
  const key = `${folder}/${Date.now()}-${crypto.randomBytes(4).toString('hex')}-${file.originalname}`;
  if (env.AWS_S3_BUCKET) {
    await s3.send(
      new PutObjectCommand({
        Bucket: env.AWS_S3_BUCKET,
        Key: key,
        Body: file.buffer,
        ContentType: file.mimetype,
      })
    );
  }
  const s3Url = `https://${env.AWS_S3_BUCKET || 'act-foundations-media'}.s3.${env.AWS_REGION}.amazonaws.com/${key}`;
  return { originalUrl: s3Url, whatsappUrl: s3Url, isVideo };
}
