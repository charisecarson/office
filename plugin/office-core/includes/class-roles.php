<?php
/**
 * Роли и возможности.
 *
 * @package Office\Core
 */

namespace Office\Core;

defined( 'ABSPATH' ) || exit;

/**
 * Администратор получает office_manage; роль office_client создаётся сразу, пока не используется.
 */
final class Roles {

	public const MANAGE = 'office_manage';
	public const READ   = 'office_read';
	public const CLIENT = 'office_client';

	/**
	 * Ставит возможности. Повторный вызов безопасен.
	 */
	public static function install(): void {
		$admin = get_role( 'administrator' );
		if ( $admin && ! $admin->has_cap( self::MANAGE ) ) {
			$admin->add_cap( self::MANAGE );
		}

		if ( ! get_role( self::CLIENT ) ) {
			add_role(
				self::CLIENT,
				'Клиент офиса',
				array(
					'read'     => true,
					self::READ => true,
				)
			);
		}
	}
}
