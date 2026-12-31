#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN
@interface MealEncoder : NSObject
- (nullable instancetype)initWithPath:(NSString *)path error:(NSError **)error;
- (nullable NSArray<NSNumber *> *)scoresForPixels:(NSData *)pixels error:(NSError **)error;
@end
NS_ASSUME_NONNULL_END
