<?php
/**
 * Вторая страница «Стена» в проекте.
 *
 * @package Office\Core
 */

namespace Office\Core\Tool_Pages;

defined( 'ABSPATH' ) || exit;

/**
 * Вторая страница «Стена» в проекте.
 */
final class Wall_Page_Two extends Wall_Page {

	/**
	 * Ключ страницы.
	 */
	public function key(): string {
		return 'wall-2';
	}

	/**
	 * Название вкладки.
	 */
	public function title(): string {
		return 'Стена 2';
	}
}
